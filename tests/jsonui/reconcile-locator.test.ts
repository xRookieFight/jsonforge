import { describe, it, expect, beforeAll } from "vitest";
import { ElementBootstrap } from "../../src/core/element/ElementBootstrap";
import { ElementNode } from "../../src/core/element/ElementNode";
import { JsonUiExporter } from "../../src/core/io/JsonUiExporter";
import { JsonUiImporter } from "../../src/core/io/JsonUiImporter";
import { reconcileImportedTree } from "../../src/core/io/jsonui/reconcile";
import {
  findBreadcrumbsAtOffset,
  findElementIdAtOffset,
  indexControlBlocks,
  mapBlocksToElements
} from "../../src/core/io/jsonui/locator";
import { BindingDescriptor } from "../../src/core/services/BindingService";

beforeAll(() => {
  ElementBootstrap.registerDefaults();
});

describe("reconcileImportedTree", () => {
  it("preserves element ids, locked, collapsed, bindings, and editor only properties across round trips", () => {
    const root = new ElementNode("panel", "root", { size: [384, 216] });
    const bgPanel = new ElementNode("panel", "frame", {
      size: [200, 120],
      texture: "textures/ui/panel_bg"
    });
    bgPanel.collapsed = true;

    const btn = new ElementNode("button", "submit_btn", {
      size: [100, 24],
      offset: [0, 10],
      text: "Submit",
      default_texture: "textures/ui/btn_default",
      action_type: "command",
      action_value: "/say hi"
    });
    btn.locked = true;

    const lbl = new ElementNode("label", "score", {
      size: [80, 14],
      text: "0",
      sb_source: "player_score",
      sb_index: 2
    });

    bgPanel.addChild(btn);
    bgPanel.addChild(lbl);
    root.addChild(bgPanel);

    const bindings: Record<string, BindingDescriptor[]> = {
      [lbl.id]: [{ id: "b1", binding_name: "#player_score_sidebar", binding_type: "collection", binding_collection_name: "scoreboard_scores" }]
    };

    // Export, tweak offset in JSON text, reimport and reconcile.
    const exporter = new JsonUiExporter();
    const { text } = exporter.export("app_ns", root, bindings);
    const editedText = text.replace("[0,\n            10]", "[0, 25]").replace('"offset": [\n            0,\n            10\n          ]', '"offset": [0, 25]');

    const imported = new JsonUiImporter().import(editedText);
    const reconciled = reconcileImportedTree(root, imported.root, imported.bindings ?? {});

    expect(reconciled.root.id).toBe(root.id);
    const recFrame = reconciled.root.children[0];
    expect(recFrame.id).toBe(bgPanel.id);
    expect(recFrame.typeId).toBe("panel");
    expect(recFrame.collapsed).toBe(true);

    const recBtn = recFrame.children[0];
    expect(recBtn.id).toBe(btn.id);
    expect(recBtn.locked).toBe(true);
    expect(recBtn.properties["text"]).toBe("Submit");
    expect(recBtn.properties["default_texture"]).toBe("textures/ui/btn_default");
    expect(recBtn.properties["action_type"]).toBe("command");
    expect(recBtn.properties["action_value"]).toBe("/say hi");

    const recLbl = recFrame.children[1];
    expect(recLbl.id).toBe(lbl.id);
    expect(recLbl.properties["sb_source"]).toBe("player_score");
    expect(recLbl.properties["sb_index"]).toBe(2);
    expect(reconciled.bindings[lbl.id]).toHaveLength(1);
    expect(reconciled.bindings[lbl.id][0].binding_name).toBe("#player_score_sidebar");
  });

  it("preserves element id when renaming a control in place in JSON", () => {
    const root = new ElementNode("panel", "root", { size: [384, 216] });
    const child = new ElementNode("label", "old_title", { text: "Hello", size: [100, 20] });
    child.locked = true;
    root.addChild(child);

    const { text } = new JsonUiExporter().export("ns", root);
    const renamed = text.replace('"old_title"', '"new_title"');
    const imported = new JsonUiImporter().import(renamed);
    const reconciled = reconcileImportedTree(root, imported.root, imported.bindings ?? {});

    expect(reconciled.root.children[0].name).toBe("new_title");
    expect(reconciled.root.children[0].id).toBe(child.id);
    expect(reconciled.root.children[0].locked).toBe(true);
  });
});

describe("JSONC locator and breadcrumbs", () => {
  it("maps control blocks to element ids and computes cursor breadcrumbs", () => {
    const root = new ElementNode("panel", "root", { size: [384, 216] });
    const panel = new ElementNode("panel", "card", { size: [200, 100] });
    const title = new ElementNode("label", "title", { text: "Welcome", size: [120, 20] });
    panel.addChild(title);
    root.addChild(panel);

    const { text } = new JsonUiExporter().export("ui", root);
    const blocks = indexControlBlocks(text);
    const mapping = mapBlocksToElements(blocks, root);

    expect(mapping.byId.get(root.id)?.name).toBe("root");
    expect(mapping.byId.get(panel.id)?.name).toBe("card");
    expect(mapping.byId.get(title.id)?.name).toBe("title");

    const textOffset = text.indexOf('"Welcome"');
    expect(findElementIdAtOffset(blocks, mapping, textOffset)).toBe(title.id);

    const crumbs = findBreadcrumbsAtOffset(text, textOffset);
    expect(crumbs.map(c => c.label)).toEqual(["root", "controls", "card", "controls", "title", "text"]);
  });
});
