import { describe, expect, it } from "vitest";
import { ElementNode } from "../../src/core/element/ElementNode";
import {
  computeBox,
  resolveAbsoluteBox,
  absoluteBoxOf,
  resolveChildrenLayout,
  resolveTreeLayout
} from "../../src/core/layout";

describe("layout engine", () => {
  it("preserves computeBox anchor_from and anchor_to math", () => {
    const parent = { x: 10, y: 20, width: 200, height: 100 };

    expect(computeBox(parent, [40, 20], [0, 0], "top_left", "top_left")).toEqual({
      x: 10,
      y: 20,
      width: 40,
      height: 20
    });

    expect(computeBox(parent, [40, 20], [5, -5], "center", "center")).toEqual({
      x: 10 + 100 - 20 + 5,
      y: 20 + 50 - 10 - 5,
      width: 40,
      height: 20
    });

    expect(computeBox(parent, [40, 20], [0, 0], "bottom_right", "bottom_right")).toEqual({
      x: 170,
      y: 100,
      width: 40,
      height: 20
    });
  });

  it("stacks stack_panel children vertically without piling up", () => {
    const root = new ElementNode("panel", "root", { size: [384, 216] });
    const stack = new ElementNode("stack_panel", "hud_stack", {
      size: [120, 100],
      offset: [0, 0],
      anchor_from: "top_left",
      anchor_to: "top_left",
      orientation: "vertical"
    });
    const a = new ElementNode("label", "a", { size: [80, 14], offset: [0, 0], anchor_from: "center", anchor_to: "center" });
    const hidden = new ElementNode("label", "hidden", { size: [80, 20], visible: false });
    const b = new ElementNode("label", "b", { size: [120, 24], offset: [2, 3], anchor_from: "top_left", anchor_to: "top_left" });
    const c = new ElementNode("label", "c", { size: [60, 10], offset: [0, 0], anchor_from: "top_right", anchor_to: "top_right" });

    stack.addChild(a);
    stack.addChild(hidden);
    stack.addChild(b);
    stack.addChild(c);
    root.addChild(stack);

    const children = resolveChildrenLayout(stack, { x: 0, y: 0, width: 120, height: 100 });
    expect(children[0].box).toEqual({ x: 20, y: 0, width: 80, height: 14 });
    // Hidden child does not advance the stack cursor.
    expect(children[2].box).toEqual({ x: 2, y: 17, width: 120, height: 24 });
    expect(children[3].box).toEqual({ x: 60, y: 38, width: 60, height: 10 });

    expect(resolveAbsoluteBox(root, c)).toEqual({ x: 60, y: 38, width: 60, height: 10 });
    expect(absoluteBoxOf(c)).toEqual({ x: 60, y: 38, width: 60, height: 10 });
  });

  it("stacks stack_panel children horizontally along x", () => {
    const root = new ElementNode("panel", "root", { size: [300, 100] });
    const stack = new ElementNode("stack_panel", "row", {
      size: [200, 40],
      offset: [10, 20],
      anchor_from: "top_left",
      anchor_to: "top_left",
      orientation: "horizontal"
    });
    const first = new ElementNode("panel", "first", { size: [30, 20], anchor_from: "center", anchor_to: "center" });
    const second = new ElementNode("panel", "second", { size: [50, 40], anchor_from: "top_left", anchor_to: "top_left" });

    stack.addChild(first);
    stack.addChild(second);
    root.addChild(stack);

    expect(resolveAbsoluteBox(root, first)).toEqual({ x: 10, y: 30, width: 30, height: 20 });
    expect(resolveAbsoluteBox(root, second)).toEqual({ x: 40, y: 20, width: 50, height: 40 });
  });

  it("resolves nested panel, stack_panel, and grid trees consistently", () => {
    const root = new ElementNode("panel", "root", { size: [400, 200] });
    const stack = new ElementNode("stack_panel", "stack", {
      size: [200, 160],
      anchor_from: "top_left",
      anchor_to: "top_left",
      orientation: "vertical"
    });
    const header = new ElementNode("label", "header", { size: [200, 20], anchor_from: "top_left", anchor_to: "top_left" });
    const grid = new ElementNode("grid", "inv_grid", {
      size: [180, 120],
      anchor_from: "top_left",
      anchor_to: "top_left",
      grid_dimensions: [3, 2]
    });
    const slot = new ElementNode("button", "slot_1", {
      size: [40, 40],
      anchor_from: "center",
      anchor_to: "center",
      grid_position: [2, 1]
    });

    grid.addChild(slot);
    stack.addChild(header);
    stack.addChild(grid);
    root.addChild(stack);

    const map = resolveTreeLayout(root);
    // Grid sits at y = 20, cell (2, 1) is { x: 120, y: 80, width: 60, height: 60 }.
    const expectedSlot = { x: 130, y: 90, width: 40, height: 40 };
    expect(map.get(slot.id)).toEqual(expectedSlot);
    expect(resolveAbsoluteBox(root, slot.id)).toEqual(expectedSlot);
  });
});
