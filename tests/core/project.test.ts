import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Container } from "../../src/core/di/Container";
import { ElementBootstrap } from "../../src/core/element/ElementBootstrap";
import { ElementNode } from "../../src/core/element/ElementNode";
import { ProjectSerializer } from "../../src/core/io/ProjectSerializer";
import { BindingService } from "../../src/core/services/BindingService";
import { HistoryService } from "../../src/core/services/HistoryService";
import { ProjectService } from "../../src/core/services/ProjectService";
import { SelectionService } from "../../src/core/services/SelectionService";
import { validateScreens } from "../../src/core/validation/ProjectValidator";
import { useProjectStore } from "../../src/state/projectStore";

const project = new ProjectService();
const history = new HistoryService();
const bindings = new BindingService();
const selection = new SelectionService();
const store = () => useProjectStore.getState();

const meta = () => ({ id: "p", name: "demo", namespace: "demo", rootId: "r", createdAt: 0, updatedAt: 0 });

function screenRoot(): ElementNode {
  const root = new ElementNode("panel", "root", { size: [384, 216] });
  root.addChild(new ElementNode("button", "shop_button", { size: [100, 20], action_type: "screen", action_value: "demo" }));
  return root;
}

beforeAll(async () => {
  ElementBootstrap.registerDefaults();
  await Container.boot([project, history, bindings, selection]);
});

beforeEach(() => {
  project.set(meta(), screenRoot());
  selection.clear();
});

describe("project swap", () => {
  it("drops the undo history and the bindings of the previous project", () => {
    const id = project.getRoot().children[0].id;
    store().setBindings(id, [{ id: "b", binding_name: "#a" }]);
    expect(history.canUndo()).toBe(true);

    project.set({ ...meta(), id: "other" }, screenRoot());
    expect(history.canUndo()).toBe(false);
    expect(bindings.all().size).toBe(0);
  });

  it("is still readable while closing", () => {
    let name = "";
    const off = project.bus.on("project:closing", () => {
      name = project.snapshot().meta.name;
    });
    project.close();
    off();
    expect(name).toBe("demo");
  });
});

describe("snapshot", () => {
  it("round trips screens and bindings", () => {
    const id = project.getRoot().children[0].id;
    store().setBindings(id, [{ id: "b", binding_name: "#a" }]);
    store().addScreen("shop");

    const restored = ProjectSerializer.fromJson(ProjectSerializer.toJson(project.snapshot()));
    project.load(restored);
    expect(project.getScreens().map(s => s.name)).toEqual(["demo", "shop"]);
    expect(bindings.get(id)[0].binding_name).toBe("#a");
  });

  it("opens files written before screens existed", () => {
    const { meta: m, root } = project.snapshot();
    project.load({ meta: m, root });
    expect(project.getScreens()).toHaveLength(1);
    expect(project.getRoot().children[0].name).toBe("shop_button");
  });

  it("leaves out bindings of deleted elements", () => {
    const id = project.getRoot().children[0].id;
    store().setBindings(id, [{ id: "b", binding_name: "#a" }]);
    store().selectOnly(id);
    store().deleteSelected();
    expect(project.snapshot().bindings).toEqual({});
    history.undo();
    expect(project.snapshot().bindings).toHaveProperty(id);
  });
});

describe("copies", () => {
  it("carry their bindings and share nothing with the original", () => {
    const source = project.getRoot().children[0];
    store().setBindings(source.id, [{ id: "b", binding_name: "#a" }]);
    store().selectOnly(source.id);
    store().copySelection();
    store().paste();

    const copy = project.getRoot().children[1];
    expect(copy.id).not.toBe(source.id);
    expect(bindings.get(copy.id)[0].binding_name).toBe("#a");
    (copy.properties["size"] as number[])[0] = 5;
    expect(source.properties["size"]).toEqual([100, 20]);
  });
});

describe("history", () => {
  it("folds quick edits of the same bindings into one step", () => {
    const id = project.getRoot().children[0].id;
    store().setBindings(id, [{ id: "b", binding_name: "#a" }]);
    store().setBindings(id, [{ id: "b", binding_name: "#ab" }]);
    history.undo();
    expect(bindings.get(id)).toEqual([]);
    history.redo();
    expect(bindings.get(id)[0].binding_name).toBe("#ab");
  });

  it("returns to the screen a change was made on", () => {
    const first = project.getActiveScreenId()!;
    const node = project.getRoot().children[0];
    const second = store().addScreen("shop")!;
    store().setActiveScreen(first);
    store().setProperty(node.id, "text", "Buy");
    store().setActiveScreen(second);
    history.undo();
    expect(project.getActiveScreenId()).toBe(first);
    expect(node.properties["text"]).toBeUndefined();
  });

  it("restores the old tree after a JSON edit", () => {
    const before = project.getRoot();
    store().setBindings(before.children[0].id, [{ id: "b", binding_name: "#a" }]);
    store().replaceActiveRoot(new ElementNode("panel", "next", { size: [10, 10] }), {});
    expect(project.getRoot().name).toBe("next");
    history.undo();
    expect(project.getRoot()).toBe(before);
    expect(bindings.get(before.children[0].id)).toHaveLength(1);
  });
});

describe("screens", () => {
  it("rename moves the buttons that open them, and undo moves them back", () => {
    const button = project.getRoot().children[0];
    store().renameScreen(project.getActiveScreenId()!, "hub");
    expect(button.properties["action_value"]).toBe("hub");
    history.undo();
    expect(button.properties["action_value"]).toBe("demo");
  });

  it("keep unique names and at least one screen", () => {
    store().addScreen("demo");
    expect(project.getScreens()[1].name).toBe("demo_2");
    store().deleteScreen(project.getScreens()[1].id);
    store().deleteScreen(project.getScreens()[0].id);
    expect(project.getScreens()).toHaveLength(1);
  });
});

describe("validation", () => {
  it("reports missing screens, textures and binding names", () => {
    const button = project.getRoot().children[0];
    button.properties["action_value"] = "nowhere";
    button.properties["default_texture"] = "gone.png";
    const messages = validateScreens(project.getScreens(), {
      hasTexture: () => false,
      bindingsOf: () => [{ binding_name: "", binding_type: "global" }]
    }).map(issue => issue.message);
    expect(messages.some(m => m.includes("nowhere"))).toBe(true);
    expect(messages.some(m => m.includes("gone.png"))).toBe(true);
    expect(messages.some(m => m.includes("has no name"))).toBe(true);
  });
});
