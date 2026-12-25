export interface GridDragHighlight {
  gridId: string;
  column: number;
  row: number;
  swap: boolean;
}

type Listener = (highlight: GridDragHighlight | null) => void;

let current: GridDragHighlight | null = null;
const listeners = new Set<Listener>();

export function getGridDragHighlight(): GridDragHighlight | null {
  return current;
}

export function setGridDragHighlight(next: GridDragHighlight | null): void {
  if (
    current?.gridId === next?.gridId &&
    current?.column === next?.column &&
    current?.row === next?.row &&
    current?.swap === next?.swap
  ) {
    return;
  }
  current = next;
  for (const listener of listeners) listener(current);
}

export function subscribeGridDragHighlight(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
