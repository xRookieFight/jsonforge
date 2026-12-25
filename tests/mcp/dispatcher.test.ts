import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Container } from "../../src/core/di/Container";
import { Service, ServicePriority } from "../../src/core/base/Service";
import { ElementBootstrap } from "../../src/core/element/ElementBootstrap";
import { ProjectService } from "../../src/core/services/ProjectService";
import { SelectionService } from "../../src/core/services/SelectionService";
import { HistoryService } from "../../src/core/services/HistoryService";
import { BindingService } from "../../src/core/services/BindingService";
import { TextureMeta, TextureService } from "../../src/core/services/TextureService";
import { McpDispatcher } from "../../src/core/mcp/McpDispatcher";
import { useProjectStore } from "../../src/state/projectStore";

class StubTextureService extends Service {
  private readonly items: TextureMeta[] = [
    {
      id: "vanilla:textures/ui/White",
      name: "textures/ui/White",
      mime: "image/png",
      width: 16,
      height: 16,
      nineSlice: [0, 0, 0, 0],
      url: "",
      source: "vanilla"
    }
  ];

  public getName(): string {
    return TextureService.NAME;
  }

  public getPriority(): ServicePriority {
    return ServicePriority.TEXTURE;
  }

  public list(): TextureMeta[] {
    return [...this.items];
  }

  public findByName(name: string): TextureMeta | undefined {
    return this.items.find(t => t.name === name);
  }
}

function parseToolJson(result: { content: Array<{ type: string; text?: string }>; isError?: boolean }): Record<string, unknown> {
  expect(result.isError).toBeFalsy();
  const text = result.content[0]?.text ?? "";
  return JSON.parse(text) as Record<string, unknown>;
}

describe("McpDispatcher tool dispatch", () => {
  let dispatcher: McpDispatcher;
  let project: ProjectService;

  beforeAll(async () => {
    ElementBootstrap.registerDefaults();
    if (!Container.isBooted()) {
      project = new ProjectService();
      await Container.boot([
        project,
        new SelectionService(),
        new HistoryService(),
        new BindingService(),
        new StubTextureService()
      ]);
    } else {
      project = Container.resolve<ProjectService>(ProjectService.NAME);
    }
  });

  beforeEach(() => {
    project.createNew("test_ui", "test_ns", "blank");
    useProjectStore.getState().refreshFromServices();
    dispatcher = new McpDispatcher();
  });

  it("lists all tools with valid JSON schemas and element type schemas including grid", async () => {
    const tools = dispatcher.listTools();
    const names = tools.map(t => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "get_project_info",
        "list_screens",
        "add_screen",
        "rename_screen",
        "duplicate_screen",
        "delete_screen",
        "activate_screen",
        "set_start_screen",
        "get_element_tree",
        "get_element",
        "list_element_types",
        "add_element",
        "update_element_properties",
        "rename_element",
        "move_element",
        "duplicate_element",
        "delete_element",
        "get_bindings",
        "set_bindings",
        "list_textures",
        "get_screen_json_ui",
        "replace_screen_from_json_ui",
        "validate_project",
        "undo",
        "redo",
        "batch_edit",
        "capture_canvas"
      ])
    );

    const typesRes = parseToolJson(await dispatcher.callTool("list_element_types", {}));
    const types = typesRes.types as Array<{ id: string; properties: Array<{ key: string }> }>;
    const grid = types.find(t => t.id === "grid");
    expect(grid).toBeDefined();
    expect(grid!.properties.map(p => p.key)).toContain("grid_dimensions");
  });

  it("supports screen management lifecycle", async () => {
    const added = parseToolJson(await dispatcher.callTool("add_screen", { name: "shop" }));
    const shopId = String(added.id);

    const renamed = parseToolJson(
      await dispatcher.callTool("rename_screen", { screenId: shopId, name: "shop_v2" })
    );
    expect(renamed.name).toBe("shop_v2");

    const dup = parseToolJson(await dispatcher.callTool("duplicate_screen", { screenId: shopId }));
    const dupId = String(dup.id);

    parseToolJson(await dispatcher.callTool("set_start_screen", { screenId: shopId }));
    parseToolJson(await dispatcher.callTool("activate_screen", { screenId: dupId }));

    const listed = parseToolJson(await dispatcher.callTool("list_screens", {}));
    const screens = listed.screens as Array<{ id: string; isStart: boolean; isActive: boolean }>;
    expect(screens.find(s => s.id === shopId)?.isStart).toBe(true);
    expect(screens.find(s => s.id === dupId)?.isActive).toBe(true);

    parseToolJson(await dispatcher.callTool("delete_screen", { screenId: dupId }));
    expect(project.getScreens()).toHaveLength(2);
  });

  it("adds, validates, edits, moves, duplicates, deletes elements and supports undo/redo", async () => {
    const gridRes = parseToolJson(
      await dispatcher.callTool("add_element", {
        typeId: "grid",
        name: "inventory",
        properties: { size: [180, 120], grid_dimensions: [3, 2] }
      })
    );
    const gridId = String(gridRes.id);

    const childRes = parseToolJson(
      await dispatcher.callTool("add_element", {
        typeId: "button",
        parentId: gridId,
        name: "slot_a"
      })
    );
    const childId = String(childRes.id);
    expect((childRes.properties as Record<string, unknown>)["grid_position"]).toEqual([0, 0]);

    // Invalid property value fails cleanly without mutating.
    const badUpdate = await dispatcher.callTool("update_element_properties", {
      elementId: childId,
      properties: { size: [-10, 20] }
    });
    expect(badUpdate.isError).toBe(true);

    const updated = parseToolJson(
      await dispatcher.callTool("update_element_properties", {
        elementId: childId,
        properties: { text: "Buy", grid_position: [1, 0] },
        locked: true
      })
    );
    expect(updated.locked).toBe(true);

    const fetched = parseToolJson(await dispatcher.callTool("get_element", { elementId: childId }));
    expect((fetched.properties as Record<string, unknown>)["text"]).toBe("Buy");

    const treeFiltered = parseToolJson(
      await dispatcher.callTool("get_element_tree", { maxDepth: 1, propertyKeys: ["size"] })
    );
    const tree = treeFiltered.tree as { children: Array<{ id: string; properties: Record<string, unknown>; children?: unknown[] }> };
    expect(tree.children).toHaveLength(1);
    expect(tree.children[0].children).toBeUndefined();
    expect(Object.keys(tree.children[0].properties)).toEqual(["size"]);

    // Bindings
    parseToolJson(
      await dispatcher.callTool("set_bindings", {
        elementId: childId,
        bindings: [{ binding_name: "#form_button_text", binding_type: "collection", binding_collection_name: "form_buttons" }]
      })
    );
    const gotBindings = parseToolJson(await dispatcher.callTool("get_bindings", { elementId: childId }));
    expect((gotBindings.bindings as unknown[]).length).toBe(1);

    // Undo and redo
    const undoRes = parseToolJson(await dispatcher.callTool("undo", {}));
    expect(undoRes.undone).toBe(true);
    const afterUndoBindings = parseToolJson(await dispatcher.callTool("get_bindings", { elementId: childId }));
    expect((afterUndoBindings.bindings as unknown[]).length).toBe(0);

    const redoRes = parseToolJson(await dispatcher.callTool("redo", {}));
    expect(redoRes.redone).toBe(true);
    const afterRedoBindings = parseToolJson(await dispatcher.callTool("get_bindings", { elementId: childId }));
    expect((afterRedoBindings.bindings as unknown[]).length).toBe(1);

    // Duplicate & delete
    const dup = parseToolJson(await dispatcher.callTool("duplicate_element", { elementId: childId }));
    expect(String(dup.id)).not.toBe(childId);
    parseToolJson(await dispatcher.callTool("delete_element", { elementId: String(dup.id) }));
  });

  it("applies batch_edit as one undo step and rolls back atomically on error", async () => {
    const batch = parseToolJson(
      await dispatcher.callTool("batch_edit", {
        label: "Build Card",
        operations: [
          { op: "add_element", ref: "card", typeId: "panel", name: "card", properties: { size: [160, 80] } },
          { op: "add_element", ref: "title", typeId: "label", parentId: "$ref:card", name: "title", properties: { text: "Hello" } },
          { op: "rename_element", elementId: "$ref:title", name: "card_title" }
        ]
      })
    );
    expect(batch.applied).toBe(3);
    expect(project.getRoot().children).toHaveLength(1);
    expect(project.getRoot().children[0].children[0].name).toBe("card_title");

    // One undo removes the whole batch.
    parseToolJson(await dispatcher.callTool("undo", {}));
    expect(project.getRoot().children).toHaveLength(0);

    // Failing batch rolls back earlier steps completely.
    const failed = await dispatcher.callTool("batch_edit", {
      operations: [
        { op: "add_element", ref: "p", typeId: "panel", name: "temp_panel" },
        { op: "update_element_properties", elementId: "$ref:p", properties: { not_a_real_prop: 123 } }
      ]
    });
    expect(failed.isError).toBe(true);
    expect(project.getRoot().children).toHaveLength(0);
  });

  it("exports and replaces JSON UI, lists textures, and validates the project", async () => {
    const textures = parseToolJson(await dispatcher.callTool("list_textures", { query: "white" }));
    expect(textures.returned).toBe(1);

    parseToolJson(await dispatcher.callTool("add_element", { typeId: "label", name: "greeting", properties: { text: "Hi" } }));
    const exported = parseToolJson(await dispatcher.callTool("get_screen_json_ui", {}));
    expect(String(exported.text)).toContain("greeting");

    const replaced = parseToolJson(
      await dispatcher.callTool("replace_screen_from_json_ui", {
        jsonText: JSON.stringify({
          namespace: "custom_ns",
          main_root: {
            type: "panel",
            size: [384, 216],
            controls: [{ hero_label: { type: "label" } }]
          },
          hero_label: {
            type: "label",
            size: [100, 20],
            text: "Imported"
          }
        })
      })
    );
    expect(replaced.rootName).toBe("main_root");
    expect(project.getRoot().name).toBe("main_root");

    const validation = parseToolJson(await dispatcher.callTool("validate_project", {}));
    expect(validation.valid).toBe(true);
  });

  it("rejects unknown tools and bad arguments cleanly", async () => {
    const unknown = await dispatcher.callTool("no_such_tool", {});
    expect(unknown.isError).toBe(true);

    const badArgs = await dispatcher.callTool("add_element", { typeId: "" });
    expect(badArgs.isError).toBe(true);
  });
});
