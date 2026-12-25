import { ElementNode } from "../element/ElementNode";
import { ResolvedBox } from "./anchorMath";

export type GridFillDirection = "horizontal" | "vertical";
export type GridCellPosition = [number, number];

export interface GridPlacement {
  child: ElementNode;
  column: number;
  row: number;
  overflow: boolean;
  cellBox: ResolvedBox;
}

export interface GridMoveEdit {
  elementId: string;
  prev: GridCellPosition | undefined;
  next: GridCellPosition;
}

export function gridDimensions(node: ElementNode): [number, number] {
  const raw = node.properties["grid_dimensions"];
  if (Array.isArray(raw) && raw.length >= 2) {
    const cols = Number(raw[0]);
    const rows = Number(raw[1]);
    return [
      Number.isFinite(cols) ? Math.max(1, Math.floor(cols)) : 1,
      Number.isFinite(rows) ? Math.max(1, Math.floor(rows)) : 1
    ];
  }
  return [1, 1];
}

export function gridFillDirection(node: ElementNode): GridFillDirection {
  return node.properties["grid_fill_direction"] === "vertical" ? "vertical" : "horizontal";
}

export function gridMaxItems(node: ElementNode): number {
  const raw = Number(node.properties["maximum_grid_items"] ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.floor(raw);
}

export function gridCapacity(node: ElementNode): number {
  const [cols, rows] = gridDimensions(node);
  const cells = cols * rows;
  const max = gridMaxItems(node);
  return max > 0 ? Math.min(cells, max) : cells;
}

export function parseGridPosition(node: ElementNode): GridCellPosition | null {
  const raw = node.properties["grid_position"];
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const col = Number(raw[0]);
  const row = Number(raw[1]);
  if (!Number.isFinite(col) || !Number.isFinite(row)) return null;
  if (col < 0 || row < 0) return null;
  return [Math.floor(col), Math.floor(row)];
}

export function cellKey(column: number, row: number): string {
  return `${column},${row}`;
}

export function cellOrder(columns: number, rows: number, direction: GridFillDirection): GridCellPosition[] {
  const out: GridCellPosition[] = [];
  if (direction === "vertical") {
    for (let c = 0; c < columns; c++) {
      for (let r = 0; r < rows; r++) out.push([c, r]);
    }
  } else {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) out.push([c, r]);
    }
  }
  return out;
}

export function gridCellBox(
  gridBox: ResolvedBox,
  columns: number,
  rows: number,
  column: number,
  row: number
): ResolvedBox {
  const safeCols = Math.max(1, columns);
  const safeRows = Math.max(1, rows);
  const cellW = gridBox.width / safeCols;
  const cellH = gridBox.height / safeRows;
  return {
    x: gridBox.x + column * cellW,
    y: gridBox.y + row * cellH,
    width: cellW,
    height: cellH
  };
}

export function gridCellAtPoint(
  gridBox: ResolvedBox,
  columns: number,
  rows: number,
  x: number,
  y: number
): GridCellPosition {
  const safeCols = Math.max(1, columns);
  const safeRows = Math.max(1, rows);
  const cellW = gridBox.width / safeCols;
  const cellH = gridBox.height / safeRows;
  const rawCol = cellW > 0 ? Math.floor((x - gridBox.x) / cellW) : 0;
  const rawRow = cellH > 0 ? Math.floor((y - gridBox.y) / cellH) : 0;
  return [
    Math.max(0, Math.min(safeCols - 1, rawCol)),
    Math.max(0, Math.min(safeRows - 1, rawRow))
  ];
}

function nextOverflowCell(
  columns: number,
  rows: number,
  direction: GridFillDirection,
  occupied: Set<string>
): GridCellPosition {
  if (direction === "vertical") {
    for (let c = columns; ; c++) {
      for (let r = 0; r < rows; r++) {
        if (!occupied.has(cellKey(c, r))) return [c, r];
      }
    }
  }
  for (let r = rows; ; r++) {
    for (let c = 0; c < columns; c++) {
      if (!occupied.has(cellKey(c, r))) return [c, r];
    }
  }
}

/**
 * Resolves every child of a grid to a cell without dropping overflow items.
 *
 * Explicit in-bounds positions win first, then out-of-bounds positions keep
 * their stored coordinates marked as overflow so shrinking a grid never hides
 * children silently. Unassigned or colliding children take the first free
 * cell in fill order, or an overflow slot when the grid is full.
 */
export function resolveGridPlacements(gridNode: ElementNode, gridBox: ResolvedBox): GridPlacement[] {
  const [columns, rows] = gridDimensions(gridNode);
  const direction = gridFillDirection(gridNode);
  const maxItems = gridMaxItems(gridNode);
  const order = cellOrder(columns, rows, direction);
  const allowedInBounds = maxItems > 0 ? order.slice(0, maxItems) : order;
  const allowedKeys = new Set(allowedInBounds.map(([c, r]) => cellKey(c, r)));

  const occupied = new Set<string>();
  const assigned = new Map<string, { column: number; row: number; overflow: boolean }>();
  const pending: ElementNode[] = [];

  for (const child of gridNode.children) {
    const pos = parseGridPosition(child);
    if (!pos) {
      pending.push(child);
      continue;
    }
    const key = cellKey(pos[0], pos[1]);
    if (allowedKeys.has(key) && !occupied.has(key)) {
      occupied.add(key);
      assigned.set(child.id, { column: pos[0], row: pos[1], overflow: false });
    } else if (!occupied.has(key)) {
      // Out of bounds after shrink or beyond max items: keep visible as overflow.
      occupied.add(key);
      assigned.set(child.id, { column: pos[0], row: pos[1], overflow: true });
    } else {
      pending.push(child);
    }
  }

  for (const child of pending) {
    let chosen: GridCellPosition | null = null;
    for (const candidate of allowedInBounds) {
      if (!occupied.has(cellKey(candidate[0], candidate[1]))) {
        chosen = candidate;
        break;
      }
    }
    if (chosen) {
      occupied.add(cellKey(chosen[0], chosen[1]));
      assigned.set(child.id, { column: chosen[0], row: chosen[1], overflow: false });
    } else {
      const overflowPos = nextOverflowCell(columns, rows, direction, occupied);
      occupied.add(cellKey(overflowPos[0], overflowPos[1]));
      assigned.set(child.id, { column: overflowPos[0], row: overflowPos[1], overflow: true });
    }
  }

  return gridNode.children.map(child => {
    const slot = assigned.get(child.id)!;
    return {
      child,
      column: slot.column,
      row: slot.row,
      overflow: slot.overflow,
      cellBox: gridCellBox(gridBox, columns, rows, slot.column, slot.row)
    };
  });
}

/** First free cell in fill order, falling back to an overflow slot if full. */
export function firstFreeGridCell(gridNode: ElementNode): GridCellPosition {
  const [columns, rows] = gridDimensions(gridNode);
  const direction = gridFillDirection(gridNode);
  const maxItems = gridMaxItems(gridNode);
  const order = cellOrder(columns, rows, direction);
  const allowedInBounds = maxItems > 0 ? order.slice(0, maxItems) : order;

  const placements = resolveGridPlacements(gridNode, { x: 0, y: 0, width: columns, height: rows });
  const occupied = new Set(placements.map(p => cellKey(p.column, p.row)));

  for (const candidate of allowedInBounds) {
    if (!occupied.has(cellKey(candidate[0], candidate[1]))) return candidate;
  }
  return nextOverflowCell(columns, rows, direction, occupied);
}

/** Finds the child currently placed at the given cell. */
export function findGridOccupant(
  gridNode: ElementNode,
  column: number,
  row: number,
  excludeId?: string
): ElementNode | null {
  const [columns, rows] = gridDimensions(gridNode);
  const placements = resolveGridPlacements(gridNode, { x: 0, y: 0, width: columns, height: rows });
  for (const p of placements) {
    if (p.child.id === excludeId) continue;
    if (p.column === column && p.row === row) return p.child;
  }
  return null;
}

/**
 * Computes the property edits for moving a child to a target cell, swapping
 * with any occupant already in that cell.
 */
export function planGridMove(
  gridNode: ElementNode,
  draggedId: string,
  targetCol: number,
  targetRow: number
): GridMoveEdit[] {
  const [columns, rows] = gridDimensions(gridNode);
  const placements = resolveGridPlacements(gridNode, { x: 0, y: 0, width: columns, height: rows });
  const draggedPlacement = placements.find(p => p.child.id === draggedId);
  if (!draggedPlacement) return [];
  if (draggedPlacement.column === targetCol && draggedPlacement.row === targetRow) return [];

  const edits: GridMoveEdit[] = [];
  const prevDragged = parseGridPosition(draggedPlacement.child) ?? undefined;
  edits.push({
    elementId: draggedId,
    prev: prevDragged,
    next: [targetCol, targetRow]
  });

  const occupant = placements.find(
    p => p.child.id !== draggedId && p.column === targetCol && p.row === targetRow
  );
  if (occupant) {
    const prevOccupant = parseGridPosition(occupant.child) ?? undefined;
    edits.push({
      elementId: occupant.child.id,
      prev: prevOccupant,
      next: [draggedPlacement.column, draggedPlacement.row]
    });
  }

  return edits;
}
