import { beforeAll, describe, expect, it } from "vitest";
import { FORM_BUTTON_BINDINGS, serverFormTemplate } from "../../src/core/addon/AddonTemplates";
import { AddonScreen, screenFlags } from "../../src/core/addon/AddonTypes";
import { ScreenSerializer } from "../../src/core/addon/ScreenSerializer";
import { generateScript } from "../../src/core/addon/ScriptGenerator";
import { Container } from "../../src/core/di/Container";
import { ElementBootstrap } from "../../src/core/element/ElementBootstrap";
import { ElementNode } from "../../src/core/element/ElementNode";
import { BindingService } from "../../src/core/services/BindingService";
import { ProjectService } from "../../src/core/services/ProjectService";

type Json = Record<string, any>;

const bindings = new BindingService();

beforeAll(async () => {
  ElementBootstrap.registerDefaults();
  await Container.boot([new ProjectService(), bindings]);
});

function serialize(root: ElementNode, scaleMode: "fit" | "absolute" = "fit"): Json {
  return new ScreenSerializer({ namespace: "demo", resolveTexture: name => name, scaleMode }).serialize(root) as Json;
}

function tree(...children: ElementNode[]): ElementNode {
  const root = new ElementNode("panel", "root", { size: [200, 100] });
  children.forEach(child => root.addChild(child));
  return root;
}

const button = (name: string, y: number, props: Json = {}) =>
  new ElementNode("button", name, {
    size: [100, 20],
    offset: [0, y],
    anchor_from: "top_middle",
    anchor_to: "top_middle",
    ...props
  });

describe("form button grid", () => {
  it("covers the drawn buttons whatever they are anchored to", () => {
    const grid = serialize(tree(button("a", 10), button("b", 40))).demo.controls[0].a;
    expect(grid).toMatchObject({
      type: "grid",
      anchor_from: "top_left",
      anchor_to: "top_left",
      offset: ["25%", "10%"],
      size: ["50%", "50%"],
      grid_dimensions: [1, 2]
    });
  });

  it("keeps drawn units in absolute mode", () => {
    const grid = serialize(tree(button("a", 10), button("b", 40)), "absolute").demo.controls[0].a;
    expect(grid.offset).toEqual([50, 10]);
    expect(grid.size).toEqual([100, 50]);
  });

  it("is not used when other buttons sit elsewhere, so indexes stay right", () => {
    const side = new ElementNode("panel", "side", { size: [50, 50] });
    side.addChild(button("c", 0));
    const file = serialize(tree(button("a", 10), button("b", 40), side));
    const second = file.demo.controls[1].b;
    expect(second.type).toBe("collection_panel");
    expect(Object.values<Json>(second.controls[0])[0].collection_index).toBe(1);
  });
});

describe("controls", () => {
  it("keeps the bindings a form button needs next to custom ones", () => {
    const node = button("a", 10);
    bindings.set(node.id, [{ id: "x", binding_name: "#mine", source_property_name: "" }]);
    const inner = Object.values<Json>(serialize(tree(node)).demo.controls[0].a.controls[0])[0];
    expect(inner.bindings).toEqual([...FORM_BUTTON_BINDINGS, { binding_name: "#mine" }]);
  });

  it("gives label text the full width of its box", () => {
    const label = new ElementNode("label", "title", { size: [100, 10], text: "Hi" });
    const box = serialize(tree(label)).demo.controls[0].title;
    expect(box.size).toEqual(["50%", "10%"]);
    expect(box.controls[0].title_text.size).toEqual(["100%", "default"]);
  });

  it("puts grid items into their cells", () => {
    const grid = new ElementNode("grid", "slots", { size: [100, 50], grid_dimensions: [2, 1] });
    grid.addChild(new ElementNode("image", "one", { size: [25, 25], grid_position: [1, 0] }));
    grid.addChild(new ElementNode("image", "two", { size: [50, 50] }));
    const cells = serialize(tree(grid)).demo.controls[0].slots.controls.map((c: Json) => Object.values<Json>(c)[0]);
    expect(cells.map((c: Json) => c.grid_position)).toEqual([[1, 0], [0, 0]]);
    expect(cells[0].size).toEqual(["50%", "100%"]);
    expect(cells[0].controls[0].one.size).toEqual(["50%", "50%"]);
  });
});

describe("several screens", () => {
  const screens: AddonScreen[] = [
    { name: "Main", target: "shop", namespace: "demo", root: tree(button("go", 0, { action_type: "screen", action_value: "shop_items" })) },
    { name: "shop_items", namespace: "demo_items", root: tree(button("back", 0, { action_type: "screen", action_value: "shop" })) }
  ];

  it("get flags that cannot match each other", () => {
    const flags = screenFlags(screens);
    expect(flags).toEqual(["[Main]", "[shop_items]"]);
    expect(screenFlags([screens[0]])).toEqual(["Main"]);
  });

  it("open each other by the flag they are routed with", () => {
    const script = generateScript(screens, { triggerItem: "minecraft:stick" });
    expect(script).toContain('type: "screen", value: "[shop_items]"');
    expect(script).toContain('type: "screen", value: "[Main]"');
  });
});

describe("server_form.json", () => {
  it("falls back to the vanilla form when no screen matches", () => {
    const file: Json = JSON.parse(
      serverFormTemplate([
        { flag: "[a]", namespace: "a" },
        { flag: "[b]", namespace: "b" }
      ])
    );
    const vanilla = file.jsonforge_router.controls[0].vanilla_form;
    expect(vanilla.bindings[1].source_property_name).toBe(
      "(((#title_text - '[a]') = #title_text) and ((#title_text - '[b]') = #title_text))"
    );
    expect(file["custom_form@common_dialogs.main_panel_no_buttons"]).toEqual({});
  });
});
