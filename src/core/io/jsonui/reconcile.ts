import { ElementNode } from "../../element/ElementNode";
import { ButtonElement } from "../../element/impl/ButtonElement";
import { LabelElement } from "../../element/impl/LabelElement";
import { PropertyValue } from "../../property/base/PropertyType";
import { BindingDescriptor } from "../../services/BindingService";

export interface ReconcileResult {
  root: ElementNode;
  bindings: Record<string, BindingDescriptor[]>;
}

/**
 * Matches a freshly imported tree against the existing tree so element ids,
 * locked and collapsed flags, and editor only properties survive code edits.
 */
export function reconcileImportedTree(
  prevRoot: ElementNode,
  nextRoot: ElementNode,
  nextBindings: Record<string, BindingDescriptor[]>
): ReconcileResult {
  const usedPrev = new Set<string>();
  const matchedPairs = new Map<ElementNode, ElementNode>();
  const unmatchedNext: ElementNode[] = [];

  const bindMatch = (nextNode: ElementNode, prevNode: ElementNode) => {
    usedPrev.add(prevNode.id);
    matchedPairs.set(nextNode, prevNode);
  };

  bindMatch(nextRoot, prevRoot);

  const matchChildren = (prevParent: ElementNode, nextParent: ElementNode) => {
    const prevPool = prevParent.children.filter(c => !usedPrev.has(c.id));
    const pendingNext: Array<{ node: ElementNode; index: number }> = [];

    // Pass 1: exact name match among siblings, in occurrence order.
    const byName = new Map<string, ElementNode[]>();
    for (const child of prevPool) {
      const bucket = byName.get(child.name) ?? [];
      bucket.push(child);
      byName.set(child.name, bucket);
    }

    nextParent.children.forEach((child, index) => {
      const bucket = byName.get(child.name);
      const hit = bucket?.shift();
      if (hit) {
        bindMatch(child, hit);
        matchChildren(hit, child);
      } else {
        pendingNext.push({ node: child, index });
      }
    });

    // Pass 2: same sibling index and typeId (handles in place renames in JSON).
    const stillPending: ElementNode[] = [];
    for (const { node, index } of pendingNext) {
      const candidate = prevParent.children[index];
      if (candidate && !usedPrev.has(candidate.id) && compatibleType(candidate, node)) {
        bindMatch(node, candidate);
        matchChildren(candidate, node);
      } else {
        stillPending.push(node);
      }
    }

    for (const node of stillPending) {
      collectSubtree(node, unmatchedNext);
    }
  };

  matchChildren(prevRoot, nextRoot);

  // Pass 3: unique global name + compatible type for elements moved across parents.
  if (unmatchedNext.length > 0) {
    const allPrev: ElementNode[] = [];
    collectSubtree(prevRoot, allPrev);
    const unusedPrev = allPrev.filter(n => !usedPrev.has(n.id));

    const prevNameCounts = new Map<string, ElementNode[]>();
    for (const n of unusedPrev) {
      const list = prevNameCounts.get(n.name) ?? [];
      list.push(n);
      prevNameCounts.set(n.name, list);
    }

    const nextNameCounts = new Map<string, number>();
    for (const n of unmatchedNext) {
      nextNameCounts.set(n.name, (nextNameCounts.get(n.name) ?? 0) + 1);
    }

    for (const node of unmatchedNext) {
      if (nextNameCounts.get(node.name) !== 1) continue;
      const candidates = prevNameCounts.get(node.name);
      if (!candidates || candidates.length !== 1) continue;
      const prev = candidates[0];
      if (!usedPrev.has(prev.id) && compatibleType(prev, node)) {
        bindMatch(node, prev);
      }
    }
  }

  const bindingsOut: Record<string, BindingDescriptor[]> = {};

  const applyAll = (node: ElementNode) => {
    const importedId = node.id;
    const prev = matchedPairs.get(node);
    if (prev) {
      node.id = prev.id;
      node.locked = prev.locked;
      node.collapsed = prev.collapsed;
      carryOverEditorProperties(prev, node);
    }
    const list = nextBindings[importedId];
    if (list && list.length > 0) {
      bindingsOut[node.id] = list;
    }
    for (const child of node.children) applyAll(child);
  };

  applyAll(nextRoot);
  return { root: nextRoot, bindings: bindingsOut };
}

function collectSubtree(node: ElementNode, out: ElementNode[]): void {
  out.push(node);
  for (const child of node.children) collectSubtree(child, out);
}

function compatibleType(prev: ElementNode, next: ElementNode): boolean {
  if (prev.typeId === next.typeId) return true;
  // A textured panel exports as `type: "image"`, so treat that pair as compatible.
  if (prev.typeId === "panel" && next.typeId === "image" && typeof prev.properties["texture"] === "string" && prev.properties["texture"].length > 0) {
    return true;
  }
  return false;
}

function carryOverEditorProperties(prev: ElementNode, next: ElementNode): void {
  if (
    prev.typeId === "panel" &&
    next.typeId === "image" &&
    typeof prev.properties["texture"] === "string" &&
    prev.properties["texture"].length > 0 &&
    typeof next.properties["texture"] === "string" &&
    next.properties["texture"].length > 0
  ) {
    next.typeId = "panel";
  }

  if (prev.typeId === "button" && next.typeId === "button") {
    copyMissingKeys(prev.properties, next.properties, ButtonElement.FORM_KEYS);
  }

  if (prev.typeId === "label" && next.typeId === "label") {
    copyMissingKeys(prev.properties, next.properties, LabelElement.SCOREBOARD_KEYS);
  }
}

function copyMissingKeys(
  source: Record<string, PropertyValue>,
  target: Record<string, PropertyValue>,
  keys: readonly string[]
): void {
  for (const key of keys) {
    if (!(key in target) && key in source) {
      target[key] = structuredClone(source[key]);
    }
  }
}
