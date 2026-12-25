import { ElementNode } from "../element/ElementNode";
import { ResolvedBox, computeBox } from "./anchorMath";
import { GridCellPosition, resolveGridPlacements } from "./gridLayout";

export interface ChildLayoutEntry {
  node: ElementNode;
  box: ResolvedBox;
  cell?: GridCellPosition;
  overflow?: boolean;
}

export function sizeOfNode(node: ElementNode): [number, number] {
  const raw = node.properties["size"];
  if (Array.isArray(raw) && raw.length >= 2) {
    const w = Number(raw[0]);
    const h = Number(raw[1]);
    return [Number.isFinite(w) ? w : 120, Number.isFinite(h) ? h : 40];
  }
  return [120, 40];
}

export function offsetOfNode(node: ElementNode): [number, number] {
  const raw = node.properties["offset"];
  if (Array.isArray(raw) && raw.length >= 2) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    return [Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0];
  }
  return [0, 0];
}

export function anchorsOfNode(node: ElementNode): [string, string] {
  return [
    (node.properties["anchor_from"] as string) ?? "center",
    (node.properties["anchor_to"] as string) ?? "center"
  ];
}

export function rootBoxOf(root: ElementNode): ResolvedBox {
  const [width, height] = sizeOfNode(root);
  return { x: 0, y: 0, width, height };
}

/** Resolves direct children of a container in absolute canvas coordinates. */
export function resolveChildrenLayout(parent: ElementNode, parentBox: ResolvedBox): ChildLayoutEntry[] {
  if (parent.typeId === "stack_panel") {
    const orientation = parent.properties["orientation"] === "horizontal" ? "horizontal" : "vertical";
    let cursor = 0;
    return parent.children.map(child => {
      const size = sizeOfNode(child);
      const offset = offsetOfNode(child);
      const [from, to] = anchorsOfNode(child);
      const visible = child.properties["visible"] !== false;

      if (orientation === "horizontal") {
        const strip: ResolvedBox = {
          x: parentBox.x + cursor,
          y: parentBox.y,
          width: size[0],
          height: parentBox.height
        };
        const cross = computeBox(strip, size, offset, from, to);
        const box: ResolvedBox = {
          x: parentBox.x + cursor + offset[0],
          y: cross.y,
          width: size[0],
          height: size[1]
        };
        if (visible) cursor += size[0];
        return { node: child, box };
      }

      const strip: ResolvedBox = {
        x: parentBox.x,
        y: parentBox.y + cursor,
        width: parentBox.width,
        height: size[1]
      };
      const cross = computeBox(strip, size, offset, from, to);
      const box: ResolvedBox = {
        x: cross.x,
        y: parentBox.y + cursor + offset[1],
        width: size[0],
        height: size[1]
      };
      if (visible) cursor += size[1];
      return { node: child, box };
    });
  }

  if (parent.typeId === "grid") {
    const placements = resolveGridPlacements(parent, parentBox);
    return placements.map(p => {
      const size = sizeOfNode(p.child);
      const offset = offsetOfNode(p.child);
      const [from, to] = anchorsOfNode(p.child);
      const box = computeBox(p.cellBox, size, offset, from, to);
      return {
        node: p.child,
        box,
        cell: [p.column, p.row],
        overflow: p.overflow
      };
    });
  }

  return parent.children.map(child => {
    const size = sizeOfNode(child);
    const offset = offsetOfNode(child);
    const [from, to] = anchorsOfNode(child);
    return {
      node: child,
      box: computeBox(parentBox, size, offset, from, to)
    };
  });
}

/**
 * Returns the resolved absolute box of any node given the root.
 * Accepts either the node instance or its id.
 */
export function resolveAbsoluteBox(
  root: ElementNode,
  target: ElementNode | string,
  rootBox: ResolvedBox = rootBoxOf(root)
): ResolvedBox | null {
  const node = typeof target === "string" ? root.findById(target) : target;
  if (!node) return null;
  if (node.id === root.id) return { ...rootBox };

  const path = node.path();
  const startIndex = path.findIndex(step => step.id === root.id);
  if (startIndex === -1) return null;

  let currentBox = rootBox;
  for (let i = startIndex; i < path.length - 1; i++) {
    const parent = path[i];
    const nextChild = path[i + 1];
    const entries = resolveChildrenLayout(parent, currentBox);
    const found = entries.find(entry => entry.node.id === nextChild.id);
    if (!found) return null;
    currentBox = found.box;
  }
  return currentBox;
}

/** Convenience wrapper resolving a node's box from its own tree root. */
export function absoluteBoxOf(node: ElementNode): ResolvedBox {
  const path = node.path();
  const root = path[0];
  return resolveAbsoluteBox(root, node, rootBoxOf(root)) ?? rootBoxOf(node);
}

/** Resolves the entire tree into a map of element id to absolute box. */
export function resolveTreeLayout(
  root: ElementNode,
  rootBox: ResolvedBox = rootBoxOf(root)
): Map<string, ResolvedBox> {
  const out = new Map<string, ResolvedBox>();
  out.set(root.id, { ...rootBox });
  const walk = (parent: ElementNode, parentBox: ResolvedBox): void => {
    for (const entry of resolveChildrenLayout(parent, parentBox)) {
      out.set(entry.node.id, entry.box);
      walk(entry.node, entry.box);
    }
  };
  walk(root, rootBox);
  return out;
}
