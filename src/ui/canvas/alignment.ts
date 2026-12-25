import { ElementNode } from "../../core/element/ElementNode";
import { ResolvedBox, computeBox, resolveAbsoluteBox } from "../../core/layout";
import { PropertyEntry } from "./textureDrop";

export type AlignMode = "left" | "center-h" | "right" | "top" | "center-v" | "bottom";

/**
 * Box the node would occupy with a zero offset.
 *
 * Measuring the neutral position first turns alignment into a plain difference,
 * whatever the anchors are.
 */
function baseBox(node: ElementNode, rootBox: ResolvedBox): { parent: ResolvedBox; box: ResolvedBox } | null {
  const path = node.path();
  if (path.length < 2) return null;
  const root = path[0];
  const parentNode = path[path.length - 2];
  const parent = resolveAbsoluteBox(root, parentNode, rootBox);
  if (!parent) return null;
  const box = computeBox(
    parent,
    (node.properties["size"] as [number, number]) ?? [120, 40],
    [0, 0],
    (node.properties["anchor_from"] as string) ?? "center",
    (node.properties["anchor_to"] as string) ?? "center"
  );
  return { parent, box };
}

/** Offsets that put the given nodes at the requested edge of their parent. */
export function alignEntries(nodes: ElementNode[], mode: AlignMode, rootBox: ResolvedBox): PropertyEntry[] {
  const entries: PropertyEntry[] = [];

  for (const node of nodes) {
    if (node.locked) continue;
    const measured = baseBox(node, rootBox);
    if (!measured) continue;
    const { parent, box } = measured;
    const prev = ((node.properties["offset"] as [number, number]) ?? [0, 0]).slice() as [number, number];

    let target = box.x;
    let horizontal = true;
    switch (mode) {
      case "left":
        target = parent.x;
        break;
      case "center-h":
        target = parent.x + (parent.width - box.width) / 2;
        break;
      case "right":
        target = parent.x + parent.width - box.width;
        break;
      case "top":
        target = parent.y;
        horizontal = false;
        break;
      case "center-v":
        target = parent.y + (parent.height - box.height) / 2;
        horizontal = false;
        break;
      case "bottom":
        target = parent.y + parent.height - box.height;
        horizontal = false;
        break;
    }

    const next: [number, number] = horizontal
      ? [Math.round(target - box.x), prev[1]]
      : [prev[0], Math.round(target - box.y)];

    if (next[0] === prev[0] && next[1] === prev[1]) continue;
    entries.push({ elementId: node.id, key: "offset", prev, next });
  }

  return entries;
}
