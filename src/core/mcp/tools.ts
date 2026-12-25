import { z } from "zod";
import { nanoid } from "nanoid";
import { Container } from "../di/Container";
import { ElementNode, ElementNodeData } from "../element/ElementNode";
import { ElementRegistry } from "../element/ElementRegistry";
import { PropertyValue } from "../property/base/PropertyType";
import { ProjectScreen, ProjectService } from "../services/ProjectService";
import { SelectionService } from "../services/SelectionService";
import { HistoryService } from "../services/HistoryService";
import { BindingDescriptor, BindingService } from "../services/BindingService";
import { TextureService } from "../services/TextureService";
import { JsonUiExporter } from "../io/JsonUiExporter";
import { JsonUiImporter } from "../io/JsonUiImporter";
import { validateProject } from "../validation/ProjectValidator";
import {
  firstFreeGridCell,
  gridCellBox,
  gridDimensions,
  resolveAbsoluteBox,
  rootBoxOf,
  sizeOfNode
} from "../layout";
import { useProjectStore } from "../../state/projectStore";
import { McpCallResult } from "./types";
import { normalizeBindingInput, validateElementProperties } from "./validation";

export interface RegisteredMcpTool<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  schema: S;
  execute(args: z.infer<S>): Promise<McpCallResult> | McpCallResult;
}

function defineTool<S extends z.ZodType>(tool: RegisteredMcpTool<S>): RegisteredMcpTool {
  return tool as unknown as RegisteredMcpTool;
}

function ok(data: unknown): McpCallResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}

function requireProject(): ProjectService {
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  if (!project.hasProject()) {
    throw new Error("No project is currently open in JsonForge.");
  }
  return project;
}

function requireScreen(project: ProjectService, screenId?: string): ProjectScreen {
  if (!screenId) {
    const active = project.getActiveScreen();
    if (!active) throw new Error("No active screen.");
    return active;
  }
  const screen = project.getScreens().find(s => s.id === screenId);
  if (!screen) throw new Error(`Screen "${screenId}" not found.`);
  return screen;
}

function findScreenForNode(project: ProjectService, elementId: string): { screen: ProjectScreen; node: ElementNode } {
  for (const screen of project.getScreens()) {
    const node = screen.root.findById(elementId);
    if (node) return { screen, node };
  }
  throw new Error(`Element "${elementId}" not found.`);
}

function countNodes(node: ElementNode): number {
  let count = 1;
  for (const child of node.children) count += countNodes(child);
  return count;
}

function serializeTreeNode(
  screenRoot: ElementNode,
  node: ElementNode,
  depth: number,
  maxDepth: number | undefined,
  includeProperties: boolean,
  propertyKeys: Set<string> | null
): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    id: node.id,
    name: node.name,
    typeId: node.typeId,
    locked: node.locked,
    childCount: node.children.length,
    box: resolveAbsoluteBox(screenRoot, node)
  };
  if (includeProperties) {
    if (propertyKeys) {
      const filtered: Record<string, PropertyValue> = {};
      for (const key of propertyKeys) {
        if (key in node.properties) filtered[key] = node.properties[key];
      }
      entry.properties = filtered;
    } else {
      entry.properties = { ...node.properties };
    }
  }
  if (maxDepth === undefined || depth < maxDepth) {
    entry.children = node.children.map(child =>
      serializeTreeNode(screenRoot, child, depth + 1, maxDepth, includeProperties, propertyKeys)
    );
  }
  return entry;
}

interface SubCommand {
  apply(): void;
  revert(): void;
}

function bindingsUnderNode(node: ElementNode, bindingService: BindingService, out: Record<string, BindingDescriptor[]> = {}): Record<string, BindingDescriptor[]> {
  const list = bindingService.get(node.id);
  if (list.length > 0) out[node.id] = list.map(b => ({ ...b }));
  for (const child of node.children) bindingsUnderNode(child, bindingService, out);
  return out;
}

function cloneNodeWithBindings(
  source: ElementNode,
  bindingService: BindingService
): { copy: ElementNode; bindingPairs: Array<{ id: string; list: BindingDescriptor[] }> } {
  const sourceBindings = bindingsUnderNode(source, bindingService);
  const bindingPairs: Array<{ id: string; list: BindingDescriptor[] }> = [];

  const copyData = (data: ElementNodeData): ElementNodeData => {
    const id = nanoid(10);
    const list = sourceBindings[data.id];
    if (list) bindingPairs.push({ id, list: list.map(b => ({ ...b, id: nanoid(8) })) });
    return {
      ...data,
      id,
      properties: structuredClone(data.properties),
      children: (data.children ?? []).map(copyData)
    };
  };

  const copy = ElementNode.fromData(copyData(source.toData()));
  copy.name = source.name + "_copy";
  return { copy, bindingPairs };
}

const bindingInputSchema = z.object({
  id: z.string().optional(),
  binding_name: z.string().optional(),
  binding_type: z.enum(["global", "view", "collection", "collection_details", "none"]).optional(),
  source_property_name: z.string().optional(),
  target_property_name: z.string().optional(),
  source_control_name: z.string().optional(),
  binding_collection_name: z.string().optional(),
  binding_name_override: z.string().optional(),
  binding_condition: z.string().optional()
});

const batchOpSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("add_element"),
    ref: z.string().min(1).optional().describe("Optional local reference id usable as $ref:<ref> by later operations in this batch."),
    typeId: z.string().min(1),
    parentId: z.string().optional(),
    name: z.string().min(1).optional(),
    properties: z.record(z.string(), z.unknown()).optional(),
    index: z.number().int().min(0).optional()
  }),
  z.object({
    op: z.literal("update_element_properties"),
    elementId: z.string().min(1),
    properties: z.record(z.string(), z.unknown()),
    locked: z.boolean().optional()
  }),
  z.object({
    op: z.literal("rename_element"),
    elementId: z.string().min(1),
    name: z.string().min(1)
  }),
  z.object({
    op: z.literal("move_element"),
    elementId: z.string().min(1),
    parentId: z.string().min(1),
    index: z.number().int().min(0).optional()
  }),
  z.object({
    op: z.literal("duplicate_element"),
    ref: z.string().min(1).optional(),
    elementId: z.string().min(1)
  }),
  z.object({
    op: z.literal("delete_element"),
    elementId: z.string().min(1)
  }),
  z.object({
    op: z.literal("set_bindings"),
    elementId: z.string().min(1),
    bindings: z.array(bindingInputSchema)
  })
]);

type BatchOp = z.infer<typeof batchOpSchema>;

function resolveRef(rawId: string, refs: Map<string, string>): string {
  if (!rawId.startsWith("$ref:")) return rawId;
  const key = rawId.slice(5);
  const resolved = refs.get(key);
  if (!resolved) throw new Error(`Unknown batch reference "$ref:${key}".`);
  return resolved;
}

/**
 * Builds an apply/revert pair for one element edit without pushing to history.
 * Used by both single edit tools and batch_edit so behavior is identical.
 */
function prepareElementOperation(
  project: ProjectService,
  op: BatchOp,
  refs: Map<string, string>
): { cmd: SubCommand; result: Record<string, unknown> } {
  const bindingService = Container.resolve<BindingService>(BindingService.NAME);
  const selection = Container.resolve<SelectionService>(SelectionService.NAME);

  switch (op.op) {
    case "add_element": {
      const type = ElementRegistry.get().get(op.typeId);
      if (!type) throw new Error(`Unknown element type "${op.typeId}".`);
      const parentId = op.parentId ? resolveRef(op.parentId, refs) : project.getRoot().id;
      const { screen, node: parent } = findScreenForNode(project, parentId);
      const parentType = ElementRegistry.get().get(parent.typeId);
      if (!parentType?.metadata().acceptsChildren) {
        throw new Error(`Parent "${parent.name}" (${parent.typeId}) does not accept children.`);
      }

      const validatedProps = op.properties ? validateElementProperties(op.typeId, op.properties) : {};
      const defaults = structuredClone(type.schema().defaults());
      const mergedProps: Record<string, PropertyValue> = { ...defaults, ...validatedProps };

      if (parent.typeId === "grid") {
        if (!("grid_position" in validatedProps)) {
          mergedProps["grid_position"] = firstFreeGridCell(parent);
        }
        if (!("size" in validatedProps)) {
          const parentBox = resolveAbsoluteBox(screen.root, parent);
          if (parentBox) {
            const [cols, rows] = gridDimensions(parent);
            const cell = gridCellBox(parentBox, cols, rows, 0, 0);
            mergedProps["size"] = [Math.max(1, Math.floor(cell.width)), Math.max(1, Math.floor(cell.height))];
          }
        }
      }

      const meta = type.metadata();
      const name = op.name?.trim() || `${meta.defaultName}_${nanoid(4)}`;
      const node = new ElementNode(op.typeId, name, mergedProps);
      const insertIndex = op.index === undefined ? undefined : Math.max(0, Math.min(op.index, parent.children.length));

      if (op.ref) refs.set(op.ref, node.id);

      return {
        cmd: {
          apply: () => {
            parent.addChild(node, insertIndex);
            selection.select(node.id);
            project.markDirty();
          },
          revert: () => {
            parent.removeChild(node);
            if (selection.ids().includes(node.id)) selection.clear();
            project.markDirty();
          }
        },
        result: {
          id: node.id,
          name: node.name,
          typeId: node.typeId,
          parentId: parent.id,
          index: insertIndex ?? parent.children.length
        }
      };
    }

    case "update_element_properties": {
      const elementId = resolveRef(op.elementId, refs);
      const { node } = findScreenForNode(project, elementId);
      const validated = validateElementProperties(node.typeId, op.properties);
      const entries = Object.entries(validated).map(([key, next]) => ({
        key,
        hadKey: key in node.properties,
        prev: node.properties[key] === undefined ? undefined : structuredClone(node.properties[key]),
        next: structuredClone(next)
      }));
      const prevLocked = node.locked;
      const nextLocked = op.locked ?? prevLocked;

      return {
        cmd: {
          apply: () => {
            for (const entry of entries) {
              if (entry.next === null && entry.key === "grid_position") delete node.properties[entry.key];
              else node.properties[entry.key] = structuredClone(entry.next);
            }
            node.locked = nextLocked;
            project.markDirty();
          },
          revert: () => {
            for (const entry of entries) {
              if (!entry.hadKey || entry.prev === undefined) delete node.properties[entry.key];
              else node.properties[entry.key] = structuredClone(entry.prev);
            }
            node.locked = prevLocked;
            project.markDirty();
          }
        },
        result: { id: node.id, updatedKeys: entries.map(e => e.key), locked: nextLocked }
      };
    }

    case "rename_element": {
      const elementId = resolveRef(op.elementId, refs);
      const { node } = findScreenForNode(project, elementId);
      const nextName = op.name.trim();
      if (!nextName) throw new Error("Element name cannot be empty.");
      const prevName = node.name;
      return {
        cmd: {
          apply: () => {
            node.name = nextName;
            project.markDirty();
          },
          revert: () => {
            node.name = prevName;
            project.markDirty();
          }
        },
        result: { id: node.id, name: nextName }
      };
    }

    case "move_element": {
      const elementId = resolveRef(op.elementId, refs);
      const parentId = resolveRef(op.parentId, refs);
      const { node } = findScreenForNode(project, elementId);
      const { node: newParent } = findScreenForNode(project, parentId);
      if (!node.parent) throw new Error("Cannot move the root element.");
      if (node.id === newParent.id || newParent.path().includes(node)) {
        throw new Error("Cannot move an element into itself or its descendant.");
      }
      const parentType = ElementRegistry.get().get(newParent.typeId);
      if (!parentType?.metadata().acceptsChildren) {
        throw new Error(`Target parent "${newParent.name}" (${newParent.typeId}) does not accept children.`);
      }

      const prevParent = node.parent;
      const prevIndex = prevParent.children.indexOf(node);
      const rawIndex = op.index ?? newParent.children.length;
      const targetIndex =
        newParent === prevParent && rawIndex > prevIndex
          ? Math.max(0, Math.min(rawIndex - 1, newParent.children.length - 1))
          : Math.max(0, Math.min(rawIndex, newParent.children.length));

      const hadGridPos = "grid_position" in node.properties;
      const prevGridPos = hadGridPos ? structuredClone(node.properties["grid_position"]) : undefined;
      const nextGridPos: [number, number] | undefined =
        newParent.typeId === "grid" && newParent !== prevParent ? firstFreeGridCell(newParent) : undefined;

      return {
        cmd: {
          apply: () => {
            prevParent.removeChild(node);
            newParent.addChild(node, targetIndex);
            if (nextGridPos) node.properties["grid_position"] = [...nextGridPos];
            project.markDirty();
          },
          revert: () => {
            newParent.removeChild(node);
            prevParent.addChild(node, prevIndex);
            if (nextGridPos) {
              if (!hadGridPos || prevGridPos === undefined) delete node.properties["grid_position"];
              else node.properties["grid_position"] = structuredClone(prevGridPos);
            }
            project.markDirty();
          }
        },
        result: { id: node.id, parentId: newParent.id, index: targetIndex }
      };
    }

    case "duplicate_element": {
      const elementId = resolveRef(op.elementId, refs);
      const { node } = findScreenForNode(project, elementId);
      if (!node.parent) throw new Error("Cannot duplicate the root element.");
      const parent = node.parent;
      const { copy, bindingPairs } = cloneNodeWithBindings(node, bindingService);
      if (parent.typeId === "grid") {
        copy.properties["grid_position"] = firstFreeGridCell(parent);
      }
      if (op.ref) refs.set(op.ref, copy.id);

      return {
        cmd: {
          apply: () => {
            for (const pair of bindingPairs) bindingService.set(pair.id, pair.list);
            parent.addChild(copy);
            selection.select(copy.id);
            project.markDirty();
          },
          revert: () => {
            parent.removeChild(copy);
            for (const pair of bindingPairs) bindingService.clear(pair.id);
            if (selection.ids().includes(copy.id)) selection.clear();
            project.markDirty();
          }
        },
        result: { id: copy.id, name: copy.name, parentId: parent.id }
      };
    }

    case "delete_element": {
      const elementId = resolveRef(op.elementId, refs);
      const { node } = findScreenForNode(project, elementId);
      if (!node.parent) throw new Error("Cannot delete the root element.");
      const parent = node.parent;
      const prevIndex = parent.children.indexOf(node);
      return {
        cmd: {
          apply: () => {
            parent.removeChild(node);
            const remaining = selection.ids().filter(id => id !== node.id);
            if (remaining.length !== selection.size()) selection.selectMany(remaining);
            project.markDirty();
          },
          revert: () => {
            parent.addChild(node, prevIndex);
            project.markDirty();
          }
        },
        result: { deletedId: node.id, parentId: parent.id }
      };
    }

    case "set_bindings": {
      const elementId = resolveRef(op.elementId, refs);
      const { node } = findScreenForNode(project, elementId);
      const next = op.bindings.map(normalizeBindingInput);
      const prev = bindingService.get(node.id).map(b => ({ ...b }));
      return {
        cmd: {
          apply: () => {
            bindingService.set(node.id, next);
            project.markDirty();
          },
          revert: () => {
            bindingService.set(node.id, prev);
            project.markDirty();
          }
        },
        result: { elementId: node.id, count: next.length, bindings: next }
      };
    }
  }
}

function runSingleOperation(label: string, op: BatchOp): Record<string, unknown> {
  const project = requireProject();
  const history = Container.resolve<HistoryService>(HistoryService.NAME);
  const refs = new Map<string, string>();
  const { cmd, result } = prepareElementOperation(project, op, refs);
  history.execute({
    label,
    apply: cmd.apply,
    revert: cmd.revert
  });
  useProjectStore.getState().refreshFromServices();
  return result;
}

export function createMcpTools(): RegisteredMcpTool[] {
  return [
    defineTool({
      name: "get_project_info",
      description: "Returns metadata, screens, selection, dirty state, and undo availability for the open project.",
      schema: z.object({}),
      execute: () => {
        const project = requireProject();
        const meta = project.getMeta();
        const selection = Container.resolve<SelectionService>(SelectionService.NAME);
        const history = Container.resolve<HistoryService>(HistoryService.NAME);
        const activeId = project.getActiveScreenId();
        return ok({
          id: meta.id,
          name: meta.name,
          namespace: meta.namespace,
          dirty: project.isDirty(),
          activeScreenId: activeId,
          screenCount: project.getScreens().length,
          screens: project.getScreens().map((s, index) => ({
            id: s.id,
            name: s.name,
            isStart: index === 0,
            isActive: s.id === activeId
          })),
          selection: selection.ids(),
          primarySelection: selection.primary(),
          canUndo: history.canUndo(),
          canRedo: history.canRedo()
        });
      }
    }),

    defineTool({
      name: "list_screens",
      description: "Lists all screens in the open project with start screen flag, active flag, root id, size, and element count.",
      schema: z.object({}),
      execute: () => {
        const project = requireProject();
        const activeId = project.getActiveScreenId();
        return ok({
          activeScreenId: activeId,
          screens: project.getScreens().map((s, index) => ({
            id: s.id,
            name: s.name,
            isStart: index === 0,
            isActive: s.id === activeId,
            rootId: s.root.id,
            rootSize: sizeOfNode(s.root),
            elementCount: countNodes(s.root)
          }))
        });
      }
    }),

    defineTool({
      name: "add_screen",
      description: "Adds a new blank screen to the open project and activates it.",
      schema: z.object({
        name: z.string().min(1).optional().describe("Optional screen name; a unique name is generated if omitted or taken.")
      }),
      execute: args => {
        const project = requireProject();
        const id = useProjectStore.getState().addScreen(args.name);
        if (!id) throw new Error("Failed to create screen.");
        const screen = requireScreen(project, id);
        return ok({ id: screen.id, name: screen.name, rootId: screen.root.id });
      }
    }),

    defineTool({
      name: "rename_screen",
      description: "Renames an existing screen and updates button screen actions pointing to it.",
      schema: z.object({
        screenId: z.string().min(1),
        name: z.string().min(1)
      }),
      execute: args => {
        const project = requireProject();
        requireScreen(project, args.screenId);
        const trimmed = args.name.trim();
        if (!trimmed) throw new Error("Screen name cannot be empty.");
        useProjectStore.getState().renameScreen(args.screenId, trimmed);
        const updated = requireScreen(project, args.screenId);
        return ok({ id: updated.id, name: updated.name });
      }
    }),

    defineTool({
      name: "duplicate_screen",
      description: "Duplicates an existing screen including its element tree and bindings, and activates the copy.",
      schema: z.object({
        screenId: z.string().min(1)
      }),
      execute: args => {
        const project = requireProject();
        requireScreen(project, args.screenId);
        const copyId = useProjectStore.getState().duplicateScreen(args.screenId);
        if (!copyId) throw new Error("Failed to duplicate screen.");
        const copy = requireScreen(project, copyId);
        return ok({ id: copy.id, name: copy.name, rootId: copy.root.id });
      }
    }),

    defineTool({
      name: "delete_screen",
      description: "Deletes a screen from the open project. Fails if it is the only remaining screen.",
      schema: z.object({
        screenId: z.string().min(1)
      }),
      execute: args => {
        const project = requireProject();
        requireScreen(project, args.screenId);
        if (project.getScreens().length <= 1) {
          throw new Error("Cannot delete the only screen in the project.");
        }
        useProjectStore.getState().deleteScreen(args.screenId);
        return ok({ deletedId: args.screenId, activeScreenId: project.getActiveScreenId() });
      }
    }),

    defineTool({
      name: "activate_screen",
      description: "Switches the active screen shown on the canvas.",
      schema: z.object({
        screenId: z.string().min(1)
      }),
      execute: args => {
        const project = requireProject();
        const screen = requireScreen(project, args.screenId);
        useProjectStore.getState().setActiveScreen(screen.id);
        return ok({ activeScreenId: screen.id, name: screen.name });
      }
    }),

    defineTool({
      name: "set_start_screen",
      description: "Sets which screen opens first in the exported pack.",
      schema: z.object({
        screenId: z.string().min(1)
      }),
      execute: args => {
        const project = requireProject();
        const screen = requireScreen(project, args.screenId);
        useProjectStore.getState().setStartScreen(screen.id);
        return ok({ startScreenId: screen.id, name: screen.name });
      }
    }),

    defineTool({
      name: "get_element_tree",
      description: "Reads the element tree of a screen with optional depth and property filters, including resolved layout boxes.",
      schema: z.object({
        screenId: z.string().optional().describe("Target screen id; defaults to the active screen."),
        rootId: z.string().optional().describe("Optional subtree root element id within the screen."),
        maxDepth: z.number().int().min(0).optional().describe("Maximum child depth to include (0 returns only the root node)."),
        includeProperties: z.boolean().optional().default(true).describe("Include element properties on each node."),
        propertyKeys: z.array(z.string()).optional().describe("When provided, include only these property keys.")
      }),
      execute: args => {
        const project = requireProject();
        const screen = requireScreen(project, args.screenId);
        const start = args.rootId ? screen.root.findById(args.rootId) : screen.root;
        if (!start) throw new Error(`Element "${args.rootId}" not found in screen "${screen.name}".`);
        const keySet = args.propertyKeys ? new Set(args.propertyKeys) : null;
        return ok({
          screenId: screen.id,
          screenName: screen.name,
          tree: serializeTreeNode(screen.root, start, 0, args.maxDepth, args.includeProperties, keySet)
        });
      }
    }),

    defineTool({
      name: "get_element",
      description: "Reads a single element's metadata, properties, bindings, child ids, and resolved layout box.",
      schema: z.object({
        elementId: z.string().min(1)
      }),
      execute: args => {
        const project = requireProject();
        const { screen, node } = findScreenForNode(project, args.elementId);
        const bindingService = Container.resolve<BindingService>(BindingService.NAME);
        return ok({
          screenId: screen.id,
          id: node.id,
          name: node.name,
          typeId: node.typeId,
          parentId: node.parent?.id ?? null,
          index: node.parent ? node.parent.children.indexOf(node) : 0,
          locked: node.locked,
          properties: { ...node.properties },
          bindings: bindingService.get(node.id),
          childIds: node.children.map(c => c.id),
          box: resolveAbsoluteBox(screen.root, node)
        });
      }
    }),

    defineTool({
      name: "list_element_types",
      description: "Lists all available Bedrock JSON UI element types with their metadata and property schemas.",
      schema: z.object({
        category: z.enum(["container", "control", "input", "display"]).optional()
      }),
      execute: args => {
        const types = ElementRegistry.get()
          .list()
          .filter(t => !args.category || t.metadata().category === args.category)
          .map(t => {
            const meta = t.metadata();
            return {
              id: meta.id,
              label: meta.label,
              category: meta.category,
              jsonUiType: meta.jsonUiType,
              acceptsChildren: meta.acceptsChildren,
              defaultName: meta.defaultName,
              properties: t.schema().list().map(p => ({
                key: p.key,
                label: p.label,
                kind: p.kind,
                group: p.group,
                default: p.default,
                ...(p.options ? { options: p.options } : {}),
                ...(p.min !== undefined ? { min: p.min } : {}),
                ...(p.max !== undefined ? { max: p.max } : {}),
                ...(p.step !== undefined ? { step: p.step } : {}),
                ...(p.description ? { description: p.description } : {})
              }))
            };
          });
        return ok({ count: types.length, types });
      }
    }),

    defineTool({
      name: "add_element",
      description: "Adds a new element under a parent (defaults to active screen root). Automatically places into the first free cell when added to a grid.",
      schema: z.object({
        typeId: z.string().min(1).describe("Element type id from list_element_types."),
        parentId: z.string().optional().describe("Parent element id; defaults to active screen root."),
        name: z.string().min(1).optional(),
        properties: z.record(z.string(), z.unknown()).optional(),
        index: z.number().int().min(0).optional()
      }),
      execute: args => {
        const res = runSingleOperation(`Add ${args.typeId}`, { op: "add_element", ...args });
        const project = requireProject();
        const { screen, node } = findScreenForNode(project, String(res.id));
        return ok({ ...res, properties: { ...node.properties }, box: resolveAbsoluteBox(screen.root, node) });
      }
    }),

    defineTool({
      name: "update_element_properties",
      description: "Updates one or more validated properties and optional lock state on an element in a single undo step.",
      schema: z.object({
        elementId: z.string().min(1),
        properties: z.record(z.string(), z.unknown()),
        locked: z.boolean().optional()
      }),
      execute: args => {
        const res = runSingleOperation("Update Properties", { op: "update_element_properties", ...args });
        const project = requireProject();
        const { screen, node } = findScreenForNode(project, args.elementId);
        return ok({
          ...res,
          properties: { ...node.properties },
          box: resolveAbsoluteBox(screen.root, node)
        });
      }
    }),

    defineTool({
      name: "rename_element",
      description: "Renames an element.",
      schema: z.object({
        elementId: z.string().min(1),
        name: z.string().min(1)
      }),
      execute: args => ok(runSingleOperation("Rename", { op: "rename_element", ...args }))
    }),

    defineTool({
      name: "move_element",
      description: "Moves or reorders an element under a target parent container.",
      schema: z.object({
        elementId: z.string().min(1),
        parentId: z.string().min(1),
        index: z.number().int().min(0).optional()
      }),
      execute: args => {
        const res = runSingleOperation("Move Element", { op: "move_element", ...args });
        const project = requireProject();
        const { screen, node } = findScreenForNode(project, args.elementId);
        return ok({ ...res, box: resolveAbsoluteBox(screen.root, node) });
      }
    }),

    defineTool({
      name: "duplicate_element",
      description: "Duplicates an element subtree including its bindings under the same parent.",
      schema: z.object({
        elementId: z.string().min(1)
      }),
      execute: args => {
        const res = runSingleOperation("Duplicate", { op: "duplicate_element", ...args });
        const project = requireProject();
        const { screen, node } = findScreenForNode(project, String(res.id));
        return ok({ ...res, box: resolveAbsoluteBox(screen.root, node) });
      }
    }),

    defineTool({
      name: "delete_element",
      description: "Deletes an element and its subtree (cannot delete a screen root).",
      schema: z.object({
        elementId: z.string().min(1)
      }),
      execute: args => ok(runSingleOperation("Delete", { op: "delete_element", ...args }))
    }),

    defineTool({
      name: "get_bindings",
      description: "Gets all JSON UI bindings attached to an element.",
      schema: z.object({
        elementId: z.string().min(1)
      }),
      execute: args => {
        const project = requireProject();
        const { node } = findScreenForNode(project, args.elementId);
        const bindings = Container.resolve<BindingService>(BindingService.NAME).get(node.id);
        return ok({ elementId: node.id, bindings });
      }
    }),

    defineTool({
      name: "set_bindings",
      description: "Replaces the bindings of an element in one undo step.",
      schema: z.object({
        elementId: z.string().min(1),
        bindings: z.array(bindingInputSchema)
      }),
      execute: args => {
        const project = requireProject();
        const { node } = findScreenForNode(project, args.elementId);
        const normalized = args.bindings.map(normalizeBindingInput);
        useProjectStore.getState().setBindings(node.id, normalized);
        return ok({ elementId: node.id, count: normalized.length, bindings: normalized });
      }
    }),

    defineTool({
      name: "list_textures",
      description: "Lists textures available in the project library (user uploads, vanilla textures, and presets).",
      schema: z.object({
        source: z.enum(["user", "vanilla", "preset"]).optional(),
        query: z.string().optional().describe("Case-insensitive substring match on texture name or style."),
        limit: z.number().int().min(1).max(500).optional().default(100)
      }),
      execute: args => {
        const service = Container.resolve<TextureService>(TextureService.NAME);
        const q = args.query?.trim().toLowerCase();
        const filtered = service.list().filter(tex => {
          if (args.source && tex.source !== args.source) return false;
          if (q && !tex.name.toLowerCase().includes(q) && !(tex.style ?? "").toLowerCase().includes(q)) {
            return false;
          }
          return true;
        });
        const items = filtered.slice(0, args.limit).map(tex => ({
          id: tex.id,
          name: tex.name,
          width: tex.width,
          height: tex.height,
          nineSlice: tex.nineSlice,
          source: tex.source,
          ...(tex.style ? { style: tex.style } : {})
        }));
        return ok({ total: filtered.length, returned: items.length, textures: items });
      }
    }),

    defineTool({
      name: "get_screen_json_ui",
      description: "Exports the JSON UI document for a screen.",
      schema: z.object({
        screenId: z.string().optional().describe("Screen id; defaults to active screen.")
      }),
      execute: args => {
        const project = requireProject();
        const screen = requireScreen(project, args.screenId);
        const namespace = project.getMeta().namespace;
        const exported = new JsonUiExporter().export(namespace, screen.root);
        return ok({
          screenId: screen.id,
          screenName: screen.name,
          namespace,
          text: exported.text
        });
      }
    }),

    defineTool({
      name: "replace_screen_from_json_ui",
      description: "Replaces a screen's element tree and bindings by importing a Bedrock JSON UI string as one undo step.",
      schema: z.object({
        jsonText: z.string().min(2).describe("Valid JSON UI text to import."),
        screenId: z.string().optional().describe("Target screen id; defaults to active screen.")
      }),
      execute: args => {
        const project = requireProject();
        const screen = requireScreen(project, args.screenId);
        const imported = new JsonUiImporter().import(args.jsonText);
        if (!imported.root) throw new Error("Imported JSON UI produced no root element.");
        if (project.getActiveScreenId() !== screen.id) {
          useProjectStore.getState().setActiveScreen(screen.id);
        }
        useProjectStore.getState().replaceActiveRoot(imported.root, imported.bindings ?? {}, "MCP Replace JSON UI");
        return ok({
          screenId: screen.id,
          screenName: screen.name,
          namespace: imported.namespace,
          rootId: imported.root.id,
          rootName: imported.root.name,
          elementCount: countNodes(imported.root)
        });
      }
    }),

    defineTool({
      name: "validate_project",
      description: "Runs project validation across all screens and returns errors and warnings.",
      schema: z.object({}),
      execute: () => {
        requireProject();
        const issues = validateProject();
        const errorCount = issues.filter(i => i.severity === "error").length;
        const warningCount = issues.filter(i => i.severity === "warning").length;
        return ok({ valid: errorCount === 0, errorCount, warningCount, issues });
      }
    }),

    defineTool({
      name: "undo",
      description: "Undoes the most recent edit in project history.",
      schema: z.object({}),
      execute: () => {
        requireProject();
        const history = Container.resolve<HistoryService>(HistoryService.NAME);
        if (!history.canUndo()) {
          return ok({ undone: false, canUndo: false, canRedo: history.canRedo() });
        }
        history.undo();
        useProjectStore.getState().refreshFromServices();
        return ok({ undone: true, canUndo: history.canUndo(), canRedo: history.canRedo() });
      }
    }),

    defineTool({
      name: "redo",
      description: "Redoes the most recently undone edit in project history.",
      schema: z.object({}),
      execute: () => {
        requireProject();
        const history = Container.resolve<HistoryService>(HistoryService.NAME);
        if (!history.canRedo()) {
          return ok({ redone: false, canUndo: history.canUndo(), canRedo: false });
        }
        history.redo();
        useProjectStore.getState().refreshFromServices();
        return ok({ redone: true, canUndo: history.canUndo(), canRedo: history.canRedo() });
      }
    }),

    defineTool({
      name: "batch_edit",
      description:
        "Applies multiple element operations in order as one undo step. Rolls back everything if any operation fails. Supports ref and $ref:<name> to reference newly created elements in later steps.",
      schema: z.object({
        label: z.string().min(1).optional().default("MCP Batch Edit"),
        operations: z.array(batchOpSchema).min(1).max(100)
      }),
      execute: args => {
        const project = requireProject();
        const history = Container.resolve<HistoryService>(HistoryService.NAME);
        const refs = new Map<string, string>();
        const executed: SubCommand[] = [];
        const results: Array<Record<string, unknown>> = [];

        try {
          for (let i = 0; i < args.operations.length; i++) {
            const op = args.operations[i];
            const prepared = prepareElementOperation(project, op, refs);
            prepared.cmd.apply();
            executed.push(prepared.cmd);
            results.push({ step: i, op: op.op, ...prepared.result });
          }
        } catch (err) {
          for (let i = executed.length - 1; i >= 0; i--) {
            executed[i].revert();
          }
          useProjectStore.getState().refreshFromServices();
          const msg = err instanceof Error ? err.message : String(err);
          throw new Error(`Batch failed at step ${executed.length}: ${msg}`);
        }

        history.push({
          label: args.label,
          apply: () => {
            for (const step of executed) step.apply();
          },
          revert: () => {
            for (let i = executed.length - 1; i >= 0; i--) executed[i].revert();
          }
        });
        useProjectStore.getState().refreshFromServices();

        return ok({
          applied: results.length,
          refs: Object.fromEntries(refs),
          results
        });
      }
    }),

    defineTool({
      name: "capture_canvas",
      description: "Captures a PNG screenshot of the live editor canvas board.",
      schema: z.object({}),
      execute: () => {
        const project = requireProject();
        const screen = project.getActiveScreen();
        if (!screen) throw new Error("No active screen.");
        if (typeof document === "undefined") {
          throw new Error("Canvas capture requires a live desktop window.");
        }
        const board = document.querySelector<HTMLElement>(".jf-canvas__board");
        if (!board) throw new Error("Canvas board is not currently visible.");
        const rect = board.getBoundingClientRect();
        const x = Math.max(0, Math.floor(rect.left));
        const y = Math.max(0, Math.floor(rect.top));
        const right = Math.min(window.innerWidth, Math.ceil(rect.right));
        const bottom = Math.min(window.innerHeight, Math.ceil(rect.bottom));
        const width = Math.max(1, right - x);
        const height = Math.max(1, bottom - y);
        if (rect.width <= 0 || rect.height <= 0) {
          throw new Error("Canvas board has zero visible area.");
        }
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                screenId: screen.id,
                screenName: screen.name,
                rootSize: [rootBoxOf(screen.root).width, rootBoxOf(screen.root).height],
                captureRect: { x, y, width, height }
              })
            }
          ],
          _captureRect: { x, y, width, height }
        };
      }
    })
  ];
}
