import { ElementNode } from "../element/ElementNode";
import { ElementRegistry } from "../element/ElementRegistry";
import { Container } from "../di/Container";
import { BindingDescriptor, BindingService } from "../services/BindingService";
import { exportTupleProperty } from "./jsonui/expressions";
import {
  EXTENDS_KEY,
  FILE_VARS_KEY,
  IMPLICIT_TYPE_KEY,
  OFFSET_EXPR_KEY,
  RAW_TYPE_KEY,
  SIZE_EXPR_KEY,
  isInternalKey
} from "./jsonui/meta";
import { exportBindingDescriptor, sanitizePropertyForExport } from "./jsonui/properties";

export {
  EXTENDS_KEY,
  FILE_VARS_KEY,
  IMPLICIT_TYPE_KEY,
  OFFSET_EXPR_KEY,
  RAW_TYPE_KEY,
  SIZE_EXPR_KEY
} from "./jsonui/meta";

export interface ExportResult {
  json: Record<string, unknown>;
  text: string;
}

/**
 * Exports an ElementNode tree to valid Bedrock JSON UI using inline nested
 * controls so hierarchy is preserved and sibling keys remain unique.
 */
export class JsonUiExporter {
  public export(
    namespace: string,
    root: ElementNode,
    bindingsMap?: Record<string, BindingDescriptor[]>
  ): ExportResult {
    const out: Record<string, unknown> = { namespace };
    const usedTopKeys = new Set<string>(["namespace"]);

    const fileVars = root.properties[FILE_VARS_KEY];
    if (fileVars && typeof fileVars === "object" && !Array.isArray(fileVars)) {
      for (const [varKey, varVal] of Object.entries(fileVars as Record<string, unknown>)) {
        if (!varKey.startsWith("$") || varVal === undefined) continue;
        out[varKey] = varVal;
        usedTopKeys.add(varKey);
      }
    }

    const rootKey = this.formatControlKey(root, usedTopKeys);
    out[rootKey] = this.exportNode(root, bindingsMap);

    const text = JSON.stringify(out, null, 2);
    return { json: out, text };
  }

  private exportNode(
    node: ElementNode,
    bindingsMap?: Record<string, BindingDescriptor[]>
  ): Record<string, unknown> {
    const type = ElementRegistry.get().get(node.typeId);
    const cleanInput = this.prepareInputProperties(node);
    const rawResult = type
      ? type.toJsonUi(cleanInput)
      : { type: node.typeId, ...cleanInput };

    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rawResult)) {
      if (key === "type") {
        result["type"] = value;
        continue;
      }
      if (key === "size") {
        const sizeVal = exportTupleProperty(value, node.properties[SIZE_EXPR_KEY]);
        if (sizeVal !== undefined) result["size"] = sizeVal;
        continue;
      }
      if (key === "offset") {
        const offsetVal = exportTupleProperty(value, node.properties[OFFSET_EXPR_KEY]);
        if (offsetVal !== undefined) result["offset"] = offsetVal;
        continue;
      }
      const sanitized = sanitizePropertyForExport(key, value);
      if (sanitized !== undefined) result[key] = sanitized;
    }

    const rawType = node.properties[RAW_TYPE_KEY];
    if (typeof rawType === "string" && rawType.length > 0 && node.typeId === "panel") {
      result["type"] = rawType;
    }

    const extendsRef = node.properties[EXTENDS_KEY];
    const implicitType = node.properties[IMPLICIT_TYPE_KEY];
    if (
      implicitType === true &&
      typeof extendsRef === "string" &&
      extendsRef.length > 0 &&
      node.typeId === "panel" &&
      !(typeof rawType === "string" && rawType.length > 0)
    ) {
      delete result["type"];
    }

    const bindings = this.resolveBindings(node.id, bindingsMap);
    if (bindings.length > 0) {
      const exported = bindings.map(exportBindingDescriptor).filter(b => Object.keys(b).length > 0);
      if (exported.length > 0) result["bindings"] = exported;
    }

    if (node.children.length > 0) {
      const usedSiblingNames = new Set<string>();
      result["controls"] = node.children.map(child => {
        const childKey = this.formatControlKey(child, usedSiblingNames);
        return { [childKey]: this.exportNode(child, bindingsMap) };
      });
    }

    return result;
  }

  private prepareInputProperties(node: ElementNode): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node.properties)) {
      if (isInternalKey(key)) continue;
      if (value === undefined || value === null) continue;
      out[key] = value;
    }
    return out;
  }

  private resolveBindings(
    nodeId: string,
    bindingsMap?: Record<string, BindingDescriptor[]>
  ): BindingDescriptor[] {
    if (bindingsMap) return bindingsMap[nodeId] ?? [];
    if (!Container.isBooted()) return [];
    return Container.resolve<BindingService>(BindingService.NAME).get(nodeId);
  }

  private formatControlKey(node: ElementNode, usedNames: Set<string>): string {
    const base = node.name.trim() || "control";
    let unique = base;
    let suffix = 2;
    while (usedNames.has(unique)) {
      unique = `${base}_${suffix++}`;
    }
    usedNames.add(unique);

    const extendsRef = node.properties[EXTENDS_KEY];
    if (typeof extendsRef === "string" && extendsRef.trim().length > 0) {
      return `${unique}@${extendsRef.trim()}`;
    }
    return unique;
  }
}
