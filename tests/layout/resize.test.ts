import { describe, expect, it } from "vitest";
import { ANCHOR_FRACTIONS, AnchorName, computeBox, computeResize, ResizeHandleVector } from "../../src/core/layout";

const ALL_ANCHORS = Object.keys(ANCHOR_FRACTIONS) as AnchorName[];
const ALL_HANDLES: ResizeHandleVector[] = [
  { dx: -1, dy: -1 },
  { dx: 0, dy: -1 },
  { dx: 1, dy: -1 },
  { dx: -1, dy: 0 },
  { dx: 1, dy: 0 },
  { dx: -1, dy: 1 },
  { dx: 0, dy: 1 },
  { dx: 1, dy: 1 }
];

describe("resize anchor math", () => {
  it("keeps the opposite edge still for every anchor and every handle", () => {
    const parent = { x: 12, y: 18, width: 384, height: 216 };
    const origSize: [number, number] = [80, 40];
    const origOffset: [number, number] = [13, -7];
    const pointerDelta: [number, number] = [-15, 11];

    for (const anchorFrom of ALL_ANCHORS) {
      for (const anchorTo of ALL_ANCHORS) {
        const before = computeBox(parent, origSize, origOffset, anchorFrom, anchorTo);

        for (const handle of ALL_HANDLES) {
          const res = computeResize({
            origSize,
            origOffset,
            anchorFrom,
            handle,
            pointerDelta
          });
          const after = computeBox(parent, res.size, res.offset, anchorFrom, anchorTo);

          // Visual drag delta must match the committed box movement exactly.
          expect(after.x - before.x).toBeCloseTo(res.visualDelta[0], 6);
          expect(after.y - before.y).toBeCloseTo(res.visualDelta[1], 6);

          if (handle.dx === -1) {
            expect(after.x + after.width).toBeCloseTo(before.x + before.width, 6);
          } else if (handle.dx === 1) {
            expect(after.x).toBeCloseTo(before.x, 6);
          } else {
            expect(after.x).toBeCloseTo(before.x, 6);
            expect(after.width).toBe(before.width);
          }

          if (handle.dy === -1) {
            expect(after.y + after.height).toBeCloseTo(before.y + before.height, 6);
          } else if (handle.dy === 1) {
            expect(after.y).toBeCloseTo(before.y, 6);
          } else {
            expect(after.y).toBeCloseTo(before.y, 6);
            expect(after.height).toBe(before.height);
          }
        }
      }
    }
  });

  it("clamps minimum size to 1 while still preserving the opposite edge", () => {
    const parent = { x: 0, y: 0, width: 200, height: 100 };
    const origSize: [number, number] = [20, 20];
    const origOffset: [number, number] = [0, 0];
    const before = computeBox(parent, origSize, origOffset, "center", "center");

    const res = computeResize({
      origSize,
      origOffset,
      anchorFrom: "center",
      handle: { dx: -1, dy: -1 },
      pointerDelta: [500, 500]
    });

    expect(res.size).toEqual([1, 1]);
    const after = computeBox(parent, res.size, res.offset, "center", "center");
    expect(after.x + after.width).toBeCloseTo(before.x + before.width, 6);
    expect(after.y + after.height).toBeCloseTo(before.y + before.height, 6);
  });

  it("handles stack_panel main-axis resizing without drifting", () => {
    const res = computeResize({
      origSize: [60, 20],
      origOffset: [0, 0],
      anchorFrom: "center",
      handle: { dx: 0, dy: 1 },
      pointerDelta: [0, 10],
      parentTypeId: "stack_panel",
      parentOrientation: "vertical"
    });
    expect(res.size).toEqual([60, 30]);
    expect(res.offset).toEqual([0, 0]);
  });
});
