import { Container } from "../di/Container";
import { ElementNode } from "../element/ElementNode";
import { TEXTURE_KEYS } from "../element/TextureKeys";
import { BindingService } from "../services/BindingService";
import { ProjectScreen, ProjectService } from "../services/ProjectService";
import { TextureService } from "../services/TextureService";

export interface ValidationIssue {
  severity: "error" | "warning";
  screenId: string;
  screenName: string;
  /** Element to jump to, or null when the whole screen is meant. */
  elementId: string | null;
  message: string;
}

/** Checks the open project for things that export badly or do nothing in game. */
export function validateProject(): ValidationIssue[] {
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  if (!project.hasProject()) return [];
  const textures = Container.resolve<TextureService>(TextureService.NAME);
  const bindings = Container.resolve<BindingService>(BindingService.NAME);
  return validateScreens(project.getScreens(), {
    hasTexture: name => textures.findByName(name) !== undefined,
    bindingsOf: id => bindings.get(id)
  });
}

export interface ValidationLookup {
  hasTexture(name: string): boolean;
  bindingsOf(elementId: string): Array<{ binding_name: string; binding_type?: string; source_property_name?: string }>;
}

export function validateScreens(screens: readonly ProjectScreen[], lookup: ValidationLookup): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const screenNames = new Set(screens.map(s => s.name));

  for (const screen of screens) {
    const report = (severity: ValidationIssue["severity"], node: ElementNode | null, message: string) =>
      issues.push({ severity, screenId: screen.id, screenName: screen.name, elementId: node?.id ?? null, message });

    if (screen.root.children.length === 0) report("warning", null, "The screen is empty.");

    const seen = new Set<string>();
    const walk = (node: ElementNode): void => {
      if (seen.has(node.name)) report("warning", node, `Name "${node.name}" is used more than once.`);
      seen.add(node.name);

      const size = node.properties["size"];
      if (Array.isArray(size) && size.some(v => typeof v === "number" && v <= 0)) {
        report("warning", node, `"${node.name}" has no visible size.`);
      }

      for (const key of TEXTURE_KEYS) {
        const texture = node.properties[key];
        if (typeof texture === "string" && texture && !lookup.hasTexture(texture)) {
          report("warning", node, `Texture "${texture}" of "${node.name}" is not in the library.`);
        }
      }

      // View bindings compute from other properties and need no name.
      for (const binding of lookup.bindingsOf(node.id)) {
        if (binding.binding_type === "view") {
          if (!binding.source_property_name) report("error", node, `A view binding of "${node.name}" has no source.`);
        } else if (binding.binding_type !== "collection_details" && !binding.binding_name) {
          report("error", node, `A binding of "${node.name}" has no name.`);
        }
      }

      if (node.typeId === "button" && node.properties["action_type"] === "screen") {
        const target = node.properties["action_value"];
        if (typeof target !== "string" || !screenNames.has(target)) {
          report("error", node, `"${node.name}" opens a screen that does not exist: "${String(target ?? "")}".`);
        }
      }

      if (node.typeId === "grid") {
        const [columns, rows] = (node.properties["grid_dimensions"] as [number, number] | undefined) ?? [1, 1];
        const capacity = Math.max(1, columns) * Math.max(1, rows);
        if (node.children.length > capacity) {
          report("error", node, `"${node.name}" has ${node.children.length} items for ${capacity} cells.`);
        }
      }

      node.children.forEach(walk);
    };
    walk(screen.root);
  }
  return issues;
}
