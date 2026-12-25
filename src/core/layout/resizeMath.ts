import { resolveAnchor } from "./anchorMath";

export interface ResizeHandleVector {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
}

export interface ResizeInput {
  origSize: [number, number];
  origOffset: [number, number];
  anchorFrom: string;
  handle: ResizeHandleVector;
  pointerDelta: [number, number];
  snap?: (value: number) => number;
  parentTypeId?: string;
  parentOrientation?: string;
}

export interface ResizeOutput {
  size: [number, number];
  offset: [number, number];
  /** Visual shift of the box top-left corner in UI units relative to start. */
  visualDelta: [number, number];
}

/**
 * Computes the next size and offset while resizing so the opposite edge stays
 * still for every anchor.
 */
export function computeResize(input: ResizeInput): ResizeOutput {
  const snap = input.snap ?? Math.round;
  const [origW, origH] = input.origSize;
  const [origOx, origOy] = input.origOffset;
  const { dx, dy } = input.handle;

  const nextW = dx === 0 ? origW : Math.max(1, snap(origW + input.pointerDelta[0] * dx));
  const nextH = dy === 0 ? origH : Math.max(1, snap(origH + input.pointerDelta[1] * dy));

  const dw = nextW - origW;
  const dh = nextH - origH;

  let [fx, fy] = resolveAnchor(input.anchorFrom);
  // Stack panels fix the main-axis origin at the stack cursor rather than anchor_from.
  if (input.parentTypeId === "stack_panel") {
    if (input.parentOrientation === "horizontal") fx = 0;
    else fy = 0;
  }

  let nextOx = origOx;
  if (dx === 1) nextOx = origOx + dw * fx;
  else if (dx === -1) nextOx = origOx - dw * (1 - fx);

  let nextOy = origOy;
  if (dy === 1) nextOy = origOy + dh * fy;
  else if (dy === -1) nextOy = origOy - dh * (1 - fy);

  const visualDelta: [number, number] = [
    dx === -1 ? -dw : 0,
    dy === -1 ? -dh : 0
  ];

  return {
    size: [nextW, nextH],
    offset: [nextOx, nextOy],
    visualDelta
  };
}
