import { describe, expect, it } from "vitest";
import { ElementBootstrap } from "../../src/core/element/ElementBootstrap";
import { ElementRegistry } from "../../src/core/element/ElementRegistry";
import { ElementNode } from "../../src/core/element/ElementNode";
import {
  cellOrder,
  firstFreeGridCell,
  gridCellAtPoint,
  gridCellBox,
  planGridMove,
  resolveGridPlacements
} from "../../src/core/layout";

describe("grid element and cell logic", () => {
  it("registers GridElement with the shared Bedrock property contract", () => {
    ElementBootstrap.registerDefaults();
    const gridType = ElementRegistry.get().get("grid");
    expect(gridType).toBeDefined();
    expect(gridType!.metadata().jsonUiType).toBe("grid");
    expect(gridType!.metadata().acceptsChildren).toBe(true);

    const keys = gridType!.schema().list().map(d => d.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "grid_dimensions",
        "grid_item_template",
        "collection_name",
        "maximum_grid_items",
        "grid_fill_direction",
        "grid_rescaling_type"
      ])
    );

    const json = gridType!.toJsonUi(gridType!.schema().defaults());
    expect(json["type"]).toBe("grid");
    expect(json["grid_dimensions"]).toEqual([3, 2]);
    expect(json["maximum_grid_items"]).toBeUndefined();
    expect(json["grid_rescaling_type"]).toBeUndefined();
  });

  it("orders cells by horizontal or vertical fill direction", () => {
    expect(cellOrder(2, 2, "horizontal")).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1]
    ]);
    expect(cellOrder(2, 2, "vertical")).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1]
    ]);
  });

  it("maps coordinates to cells and computes cell boxes accurately", () => {
    const gridBox = { x: 10, y: 20, width: 150, height: 100 };
    expect(gridCellBox(gridBox, 3, 2, 1, 1)).toEqual({ x: 60, y: 70, width: 50, height: 50 });
    expect(gridCellAtPoint(gridBox, 3, 2, 12, 25)).toEqual([0, 0]);
    expect(gridCellAtPoint(gridBox, 3, 2, 140, 90)).toEqual([2, 1]);
    // Clamps out of bounds pointers to valid cells.
    expect(gridCellAtPoint(gridBox, 3, 2, -50, 999)).toEqual([0, 1]);
  });

  it("places unassigned children into the first free cell and handles full grids without losing children", () => {
    const grid = new ElementNode("grid", "g", {
      size: [100, 100],
      grid_dimensions: [2, 2],
      grid_fill_direction: "horizontal"
    });
    const a = new ElementNode("button", "a", { grid_position: [0, 0] });
    const b = new ElementNode("button", "b", { grid_position: [1, 0] });
    const c = new ElementNode("button", "c", {});
    grid.addChild(a);
    grid.addChild(b);
    grid.addChild(c);

    expect(firstFreeGridCell(grid)).toEqual([1, 1]);

    const d = new ElementNode("button", "d", { grid_position: [1, 1] });
    grid.addChild(d);
    // Grid is now full; next free slot is an overflow cell rather than overwriting.
    expect(firstFreeGridCell(grid)).toEqual([0, 2]);

    const e = new ElementNode("button", "e", {});
    grid.addChild(e);
    const placements = resolveGridPlacements(grid, { x: 0, y: 0, width: 100, height: 100 });
    expect(placements).toHaveLength(5);
    const placedE = placements.find(p => p.child.id === e.id)!;
    expect([placedE.column, placedE.row]).toEqual([0, 2]);
    expect(placedE.overflow).toBe(true);
  });

  it("keeps children visible as overflow when the grid shrinks", () => {
    const grid = new ElementNode("grid", "g", {
      size: [120, 80],
      grid_dimensions: [2, 1]
    });
    const inBounds = new ElementNode("button", "in", { grid_position: [1, 0] });
    const outside = new ElementNode("button", "out", { grid_position: [2, 1] });
    grid.addChild(inBounds);
    grid.addChild(outside);

    const placements = resolveGridPlacements(grid, { x: 0, y: 0, width: 120, height: 80 });
    expect(placements).toHaveLength(2);
    expect(placements[0].overflow).toBe(false);
    expect(placements[1].overflow).toBe(true);
    expect([placements[1].column, placements[1].row]).toEqual([2, 1]);
  });

  it("swaps cells when dragging a child onto an occupied cell and moves cleanly to empty cells", () => {
    const grid = new ElementNode("grid", "g", {
      size: [120, 80],
      grid_dimensions: [3, 2]
    });
    const a = new ElementNode("button", "a", { grid_position: [0, 0] });
    const b = new ElementNode("button", "b", { grid_position: [2, 1] });
    grid.addChild(a);
    grid.addChild(b);

    // Move to empty cell.
    const emptyMove = planGridMove(grid, a.id, 1, 0);
    expect(emptyMove).toEqual([{ elementId: a.id, prev: [0, 0], next: [1, 0] }]);

    // Swap with occupied cell.
    const swapMove = planGridMove(grid, a.id, 2, 1);
    expect(swapMove).toEqual([
      { elementId: a.id, prev: [0, 0], next: [2, 1] },
      { elementId: b.id, prev: [2, 1], next: [0, 0] }
    ]);

    // Dropping on same cell produces no edit.
    expect(planGridMove(grid, a.id, 0, 0)).toEqual([]);
  });
});
