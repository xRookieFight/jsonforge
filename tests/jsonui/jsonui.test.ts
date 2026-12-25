import { describe, it, expect, beforeAll } from "vitest";
import { ElementBootstrap } from "../../src/core/element/ElementBootstrap";
import { ElementNode } from "../../src/core/element/ElementNode";
import { JsonUiExporter, EXTENDS_KEY, SIZE_EXPR_KEY, OFFSET_EXPR_KEY } from "../../src/core/io/JsonUiExporter";
import { JsonUiImporter } from "../../src/core/io/JsonUiImporter";
import { parseJsonc } from "../../src/core/io/jsonui/jsonc";
import { BindingDescriptor } from "../../src/core/services/BindingService";

beforeAll(() => {
  ElementBootstrap.registerDefaults();
});

describe("JSONC comments and trailing commas", () => {
  it("parses line comments, block comments, and trailing commas while keeping URLs and escapes in strings", () => {
    const source = `{
      // Top level comment
      "namespace": "vanilla_screen",
      /* Multi-line
         block comment */
      "root": {
        "type": "panel",
        "size": [384, 216,], // trailing comma in array
        "controls": [
          {
            "info_label": {
              "type": "label",
              "text": "https://example.com/a//b /* not a comment */ \\"quoted\\"",
              "color": [1, 0.5, 0,],
            },
          },
        ],
      },
    }`;

    const importer = new JsonUiImporter();
    const { namespace, root } = importer.import(source);
    expect(namespace).toBe("vanilla_screen");
    expect(root.name).toBe("root");
    expect(root.children).toHaveLength(1);
    const label = root.children[0];
    expect(label.properties["text"]).toBe('https://example.com/a//b /* not a comment */ "quoted"');
    expect(label.properties["color"]).toBe("#ff8000");
  });

  it("rejects invalid JSON such as double commas or unterminated block comments", () => {
    expect(() => parseJsonc('{ "a": [1,,2] }')).toThrow();
    expect(() => parseJsonc('{ /* unclosed')).toThrow();
  });
});

describe("nested inline controls, flat legacy exports, and mixed references", () => {
  it("exports inline nested controls with unique sibling keys and never overwrites duplicates", () => {
    const root = new ElementNode("panel", "root", { size: [384, 216] });
    const left = new ElementNode("panel", "box", { size: [100, 100], offset: [-50, 0] });
    const right = new ElementNode("panel", "box", { size: [100, 100], offset: [50, 0] });
    const leftLabel = new ElementNode("label", "title", { text: "Left", color: "#ff0000" });
    const rightLabel = new ElementNode("label", "title", { text: "Right", color: "#00ff00" });
    left.addChild(leftLabel);
    right.addChild(rightLabel);
    root.addChild(left);
    root.addChild(right);

    const exporter = new JsonUiExporter();
    const { json, text } = exporter.export("demo_ns", root);

    // Top level only has namespace and root, not flattened children.
    expect(Object.keys(json)).toEqual(["namespace", "root"]);
    const rootJson = json["root"] as Record<string, unknown>;
    const controls = rootJson["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(controls).toHaveLength(2);
    expect(Object.keys(controls[0])[0]).toBe("box");
    expect(Object.keys(controls[1])[0]).toBe("box_2");

    const leftInner = controls[0]["box"]["controls"] as Array<Record<string, Record<string, unknown>>>;
    const rightInner = controls[1]["box_2"]["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(leftInner[0]["title"]["text"]).toBe("Left");
    expect(leftInner[0]["title"]["color"]).toEqual([1, 0, 0]);
    expect(rightInner[0]["title"]["text"]).toBe("Right");
    expect(rightInner[0]["title"]["color"]).toEqual([0, 1, 0]);

    // Round trip back through importer.
    const reimported = new JsonUiImporter().import(text);
    expect(reimported.root.children).toHaveLength(2);
    expect(reimported.root.children[0].children[0].properties["text"]).toBe("Left");
    expect(reimported.root.children[1].children[0].properties["text"]).toBe("Right");
  });

  it("imports old flat JsonForge exports with { type } control references", () => {
    const legacy = JSON.stringify({
      namespace: "old_project",
      root: {
        type: "panel",
        size: [384, 216],
        controls: [{ header: { type: "panel" } }]
      },
      header: {
        type: "panel",
        size: [200, 40],
        controls: [{ caption: { type: "label" } }]
      },
      caption: {
        type: "label",
        text: "Legacy Title",
        size: [180, 20]
      }
    });

    const { namespace, root } = new JsonUiImporter().import(legacy);
    expect(namespace).toBe("old_project");
    expect(root.name).toBe("root");
    expect(root.children).toHaveLength(1);
    expect(root.children[0].name).toBe("header");
    expect(root.children[0].properties["size"]).toEqual([200, 40]);
    expect(root.children[0].children).toHaveLength(1);
    expect(root.children[0].children[0].properties["text"]).toBe("Legacy Title");
  });

  it("supports inline controls alongside top level references in the same controls list", () => {
    const mixed = JSON.stringify({
      namespace: "mixed_ns",
      shared_icon: {
        type: "image",
        texture: "textures/ui/icon",
        size: [16, 16]
      },
      screen: {
        type: "panel",
        size: [300, 200],
        controls: [
          { "icon@mixed_ns.shared_icon": { offset: [4, 4] } },
          { inline_text: { type: "label", text: "Inline", size: [100, 20] } }
        ]
      }
    });

    const { root } = new JsonUiImporter().import(mixed);
    expect(root.name).toBe("screen");
    expect(root.children).toHaveLength(2);
    expect(root.children[0].typeId).toBe("image");
    expect(root.children[0].properties["texture"]).toBe("textures/ui/icon");
    expect(root.children[0].properties["offset"]).toEqual([4, 4]);
    expect(root.children[1].typeId).toBe("label");
    expect(root.children[1].properties["text"]).toBe("Inline");
  });
});

describe("inheritance, cycle guard, external parents, and $variables", () => {
  it("resolves same file inheritance, preserves external parents, and keeps $variables", () => {
    const source = `{
      "namespace": "hud",
      "$global_pad": 8,
      "base_btn@common_buttons.light_text_button": {
        "size": [120, 24],
        "$button_text": "Default",
        "$empty_var": ""
      },
      "main": {
        "type": "panel",
        "size": [384, 216],
        "controls": [
          {
            "play_btn@hud.base_btn": {
              "offset": [0, 10],
              "$button_text": "Play"
            }
          },
          {
            "close_btn@common.close_button": {
              "offset": [-4, 4]
            }
          }
        ]
      }
    }`;

    const importer = new JsonUiImporter();
    const { namespace, root } = importer.import(source);
    expect(root.name).toBe("main");
    expect(root.children).toHaveLength(2);

    const play = root.children[0];
    expect(play.name).toBe("play_btn");
    expect(play.properties["size"]).toEqual([120, 24]);
    expect(play.properties["offset"]).toEqual([0, 10]);
    expect(play.properties["$button_text"]).toBe("Play");
    expect(play.properties["$empty_var"]).toBe("");
    expect(play.properties[EXTENDS_KEY]).toBe("common_buttons.light_text_button");

    const close = root.children[1];
    expect(close.name).toBe("close_btn");
    expect(close.properties[EXTENDS_KEY]).toBe("common.close_button");

    const exported = new JsonUiExporter().export(namespace, root);
    expect(exported.json["$global_pad"]).toBe(8);
    const mainJson = exported.json["main"] as Record<string, unknown>;
    const controls = mainJson["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(Object.keys(controls[0])[0]).toBe("play_btn@common_buttons.light_text_button");
    expect(controls[0]["play_btn@common_buttons.light_text_button"]["$button_text"]).toBe("Play");
    expect(controls[0]["play_btn@common_buttons.light_text_button"]["$empty_var"]).toBe("");
    expect(Object.keys(controls[1])[0]).toBe("close_btn@common.close_button");
    // Unresolved external parent without explicit type should not gain synthetic type: panel.
    expect(controls[1]["close_btn@common.close_button"]["type"]).toBeUndefined();
  });

  it("terminates safely when top level controls form an inheritance cycle", () => {
    const cyclic = `{
      "namespace": "cyc",
      "a@b": { "type": "panel", "size": [100, 100] },
      "b@a": { "offset": [10, 10] }
    }`;

    const { root } = new JsonUiImporter().import(cyclic);
    expect(root.name).toBe("a");
    expect(root.properties["size"]).toEqual([100, 100]);
    expect(root.properties["offset"]).toEqual([10, 10]);
  });
});

describe("bindings, sanitization, and grid passthrough", () => {
  it("imports and exports all binding fields keyed by element id", () => {
    const source = `{
      "namespace": "bind_ns",
      "root": {
        "type": "panel",
        "size": [384, 216],
        "controls": [
          {
            "score_label": {
              "type": "label",
              "text": "#score",
              "bindings": [
                {
                  "binding_name": "#player_score_sidebar",
                  "binding_type": "collection",
                  "binding_collection_name": "scoreboard_scores",
                  "binding_name_override": "#score",
                  "binding_condition": "always_when_visible",
                  "source_control_name": "parent_panel",
                  "source_property_name": "#raw_score",
                  "target_property_name": "#score"
                }
              ]
            }
          }
        ]
      }
    }`;

    const importer = new JsonUiImporter();
    const { namespace, root, bindings } = importer.import(source);
    const label = root.children[0];
    expect(bindings).toBeDefined();
    const list = bindings![label.id];
    expect(list).toHaveLength(1);
    expect(list[0].binding_name).toBe("#player_score_sidebar");
    expect(list[0].binding_type).toBe("collection");
    expect(list[0].binding_collection_name).toBe("scoreboard_scores");
    expect(list[0].binding_name_override).toBe("#score");
    expect(list[0].binding_condition).toBe("always_when_visible");
    expect(list[0].source_control_name).toBe("parent_panel");
    expect(list[0].source_property_name).toBe("#raw_score");
    expect(list[0].target_property_name).toBe("#score");

    const exported = new JsonUiExporter().export(namespace, root, bindings);
    const controls = (exported.json["root"] as Record<string, unknown>)["controls"] as Array<Record<string, Record<string, unknown>>>;
    const exportedBindings = controls[0]["score_label"]["bindings"] as Array<Record<string, unknown>>;
    expect(exportedBindings).toHaveLength(1);
    expect(exportedBindings[0]).toEqual({
      binding_name: "#player_score_sidebar",
      binding_type: "collection",
      binding_collection_name: "scoreboard_scores",
      binding_name_override: "#score",
      binding_condition: "always_when_visible",
      source_control_name: "parent_panel",
      source_property_name: "#raw_score",
      target_property_name: "#score"
    });
  });

  it("sanitizes colors, tiled, zero uv, nineslice, and default flags while preserving unknown keys and grid", () => {
    const root = new ElementNode("panel", "root", { size: [384, 216] });
    const img = new ElementNode("image", "bg", {
      size: [100, 50],
      texture: "textures/ui/bg",
      color: "#336699",
      tiled: "both",
      uv: [0, 0],
      uv_size: [0, 0],
      nineslice_size: [0, 0, 0, 0],
      alpha: 1,
      grayscale: false,
      enabled: true,
      custom_unknown_flag: "keep_me"
    });
    const grid = new ElementNode("grid", "inv_grid", {
      size: [180, 120],
      grid_dimensions: [3, 2],
      collection_name: "inventory_items"
    });
    const cell = new ElementNode("panel", "slot", {
      size: [50, 50],
      grid_position: [1, 0]
    });
    grid.addChild(cell);
    root.addChild(img);
    root.addChild(grid);

    const { json, text } = new JsonUiExporter().export("san_ns", root);
    const controls = (json["root"] as Record<string, unknown>)["controls"] as Array<Record<string, Record<string, unknown>>>;
    const bgJson = controls[0]["bg"];
    expect(bgJson["color"]).toEqual([0.2, 0.4, 0.6]);
    expect(bgJson["tiled"]).toBe(true);
    expect(bgJson["uv"]).toBeUndefined();
    expect(bgJson["uv_size"]).toBeUndefined();
    expect(bgJson["nineslice_size"]).toBeUndefined();
    expect(bgJson["alpha"]).toBeUndefined();
    expect(bgJson["grayscale"]).toBeUndefined();
    expect(bgJson["enabled"]).toBeUndefined();
    expect(bgJson["custom_unknown_flag"]).toBe("keep_me");

    const gridJson = controls[1]["inv_grid"];
    expect(gridJson["type"]).toBe("grid");
    expect(gridJson["grid_dimensions"]).toEqual([3, 2]);
    const gridControls = gridJson["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(gridControls[0]["slot"]["grid_position"]).toEqual([1, 0]);

    // Round trip through importer and exporter preserves grid type and properties.
    const reimported = new JsonUiImporter().import(text);
    const bgRe = reimported.root.children[0];
    expect(bgRe.properties["color"]).toBe("#336699");
    expect(bgRe.properties["tiled"]).toBe("both");
    expect(bgRe.properties["custom_unknown_flag"]).toBe("keep_me");

    const reExported = new JsonUiExporter().export(reimported.namespace, reimported.root);
    const reControls = (reExported.json["root"] as Record<string, unknown>)["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(reControls[1]["inv_grid"]["type"]).toBe("grid");
    expect(reControls[1]["inv_grid"]["grid_dimensions"]).toEqual([3, 2]);
  });
});

describe("string size and offset expressions", () => {
  it("resolves string sizes and offsets to finite numbers and round trips expressions until changed", () => {
    const source = `{
      "namespace": "expr_ns",
      "root": {
        "type": "panel",
        "size": [400, 200],
        "controls": [
          {
            "header": {
              "type": "panel",
              "size": ["100%", "100% - 4px"],
              "offset": ["10%", "default"]
            }
          },
          {
            "auto_box": {
              "type": "panel",
              "size": ["fill", "100%c"]
            }
          }
        ]
      }
    }`;

    const importer = new JsonUiImporter();
    const { namespace, root } = importer.import(source);
    const header = root.children[0];
    expect(header.properties["size"]).toEqual([400, 196]);
    expect(header.properties["offset"]).toEqual([40, 0]);
    expect(header.properties[SIZE_EXPR_KEY]).toBeDefined();
    expect(header.properties[OFFSET_EXPR_KEY]).toBeDefined();

    const autoBox = root.children[1];
    const autoSize = autoBox.properties["size"] as [number, number];
    expect(Number.isFinite(autoSize[0])).toBe(true);
    expect(Number.isFinite(autoSize[1])).toBe(true);
    expect(autoSize).toEqual([400, 200]);

    // Unmodified export restores exact string expressions.
    const exporter = new JsonUiExporter();
    const exported1 = exporter.export(namespace, root);
    const c1 = (exported1.json["root"] as Record<string, unknown>)["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(c1[0]["header"]["size"]).toEqual(["100%", "100% - 4px"]);
    expect(c1[0]["header"]["offset"]).toEqual(["10%", "default"]);
    expect(c1[1]["auto_box"]["size"]).toEqual(["fill", "100%c"]);

    // Changing one numeric axis on the canvas switches only that axis to the new number.
    header.properties["size"] = [400, 150];
    const exported2 = exporter.export(namespace, root);
    const c2 = (exported2.json["root"] as Record<string, unknown>)["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(c2[0]["header"]["size"]).toEqual(["100%", 150]);
  });

  it("resolves $variable size references and preserves them until modified", () => {
    const source = `{
      "namespace": "var_ns",
      "$panel_size": [240, 120],
      "root": {
        "type": "panel",
        "size": [384, 216],
        "controls": [
          {
            "card": {
              "type": "panel",
              "size": "$panel_size"
            }
          }
        ]
      }
    }`;

    const { namespace, root } = new JsonUiImporter().import(source);
    const card = root.children[0];
    expect(card.properties["size"]).toEqual([240, 120]);

    const exp1 = new JsonUiExporter().export(namespace, root);
    const c1 = (exp1.json["root"] as Record<string, unknown>)["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(c1[0]["card"]["size"]).toBe("$panel_size");

    card.properties["size"] = [260, 120];
    const exp2 = new JsonUiExporter().export(namespace, root);
    const c2 = (exp2.json["root"] as Record<string, unknown>)["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(c2[0]["card"]["size"]).toEqual([260, 120]);
  });

  it("avoids top level key collision when root is named namespace and keeps non zero uv and tiled axis", () => {
    const root = new ElementNode("panel", "namespace", { size: [384, 216] });
    const sprite = new ElementNode("image", "icon", {
      size: [32, 32],
      texture: "textures/ui/sheet",
      tiled: "x",
      uv: [16, 0],
      uv_size: [16, 16],
      nineslice_size: [2, 2, 2, 2]
    });
    root.addChild(sprite);

    const { json } = new JsonUiExporter().export("my_ns", root);
    expect(json["namespace"]).toBe("my_ns");
    expect(json["namespace_2"]).toBeDefined();
    const controls = (json["namespace_2"] as Record<string, unknown>)["controls"] as Array<Record<string, Record<string, unknown>>>;
    expect(controls[0]["icon"]["tiled"]).toBe("x");
    expect(controls[0]["icon"]["uv"]).toEqual([16, 0]);
    expect(controls[0]["icon"]["uv_size"]).toEqual([16, 16]);
    expect(controls[0]["icon"]["nineslice_size"]).toEqual([2, 2, 2, 2]);
  });
});
