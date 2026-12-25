import { ElementNode } from "../element/ElementNode";
import { ElementRegistry } from "../element/ElementRegistry";
import { BindingDescriptor } from "../services/BindingService";
import { PropertyValue } from "../property/base/PropertyType";
import { parseJsonc } from "./jsonui/jsonc";
import { VariableScope, resolveTupleProperty } from "./jsonui/expressions";
import {
  EXTENDS_KEY,
  FILE_VARS_KEY,
  IMPLICIT_TYPE_KEY,
  OFFSET_EXPR_KEY,
  RAW_TYPE_KEY,
  SIZE_EXPR_KEY
} from "./jsonui/meta";
import { convertImportedProperty, importBindingDescriptors } from "./jsonui/properties";
import { splitControlKey } from "./jsonui/locator";

export {
  EXTENDS_KEY,
  FILE_VARS_KEY,
  IMPLICIT_TYPE_KEY,
  OFFSET_EXPR_KEY,
  RAW_TYPE_KEY,
  SIZE_EXPR_KEY
} from "./jsonui/meta";

export interface ImportResult {
  namespace: string;
  root: ElementNode;
  /** Bindings by the id of the element they sit on. */
  bindings?: Record<string, BindingDescriptor[]>;
}

interface TopDef {
  rawKey: string;
  name: string;
  extendsRef: string | null;
  raw: Record<string, unknown>;
}

interface ResolvedControl {
  merged: Record<string, unknown>;
  externalExtends: string | null;
}

const DEFAULT_ROOT_SIZE: [number, number] = [384, 216];
const DEFAULT_CONTROL_SIZE: [number, number] = [120, 40];
const DEFAULT_OFFSET: [number, number] = [0, 0];

const KNOWN_BEDROCK_TYPES = new Set([
  "panel",
  "stack_panel",
  "collection_panel",
  "scrolling_panel",
  "grid",
  "image",
  "label",
  "button",
  "input_panel",
  "toggle",
  "custom"
]);

const STRUCTURAL_KEYS = new Set(["type", "controls", "bindings"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class JsonUiImporter {
  public import(text: string): ImportResult {
    const parsed = parseJsonc(text);
    if (!isPlainObject(parsed)) {
      throw new SyntaxError("JSON UI document must be a JSON object");
    }

    const namespace = typeof parsed["namespace"] === "string" && parsed["namespace"].trim().length > 0
      ? parsed["namespace"]
      : "default_namespace";

    const fileVars: VariableScope = {};
    const topDefs = new Map<string, TopDef>();
    const topOrder: TopDef[] = [];

    for (const [key, value] of Object.entries(parsed)) {
      if (key === "namespace") continue;
      if (key.startsWith("$")) {
        fileVars[key] = value;
        continue;
      }
      if (!isPlainObject(value)) continue;
      const { name, extendsRef } = splitControlKey(key);
      const def: TopDef = { rawKey: key, name, extendsRef, raw: value };
      topDefs.set(name, def);
      topOrder.push(def);
    }

    const bindings: Record<string, BindingDescriptor[]> = {};

    if (topOrder.length === 0) {
      const fallbackRoot = new ElementNode("panel", "root", {
        size: [...DEFAULT_ROOT_SIZE],
        offset: [0, 0],
        anchor_from: "center",
        anchor_to: "center"
      });
      if (Object.keys(fileVars).length > 0) {
        (fallbackRoot.properties as Record<string, unknown>)[FILE_VARS_KEY] = fileVars;
      }
      return { namespace, root: fallbackRoot, bindings };
    }

    const rootDef = this.findRoot(topOrder, topDefs, namespace);
    const resolvedRoot = this.resolveControl(
      rootDef.raw,
      rootDef.extendsRef,
      namespace,
      topDefs,
      new Set([rootDef.name])
    );

    const root = this.buildNode(
      rootDef.name,
      resolvedRoot.merged,
      resolvedRoot.externalExtends,
      DEFAULT_ROOT_SIZE,
      fileVars,
      namespace,
      topDefs,
      new Set([rootDef.name]),
      bindings,
      true
    );

    if (Object.keys(fileVars).length > 0) {
      (root.properties as Record<string, unknown>)[FILE_VARS_KEY] = fileVars;
    }

    return { namespace, root, bindings };
  }

  private findRoot(topOrder: TopDef[], topDefs: Map<string, TopDef>, namespace: string): TopDef {
    const referenced = new Set<string>();

    const markLocalRef = (extendsRef: string | null) => {
      if (!extendsRef) return;
      const local = this.resolveLocalParentName(extendsRef, namespace, topDefs);
      if (local) referenced.add(local);
    };

    const scanControls = (raw: Record<string, unknown>) => {
      const controls = raw["controls"];
      if (!Array.isArray(controls)) return;
      for (const entry of controls) {
        if (!isPlainObject(entry)) continue;
        for (const [childKey, childVal] of Object.entries(entry)) {
          const { name, extendsRef } = splitControlKey(childKey);
          markLocalRef(extendsRef);
          if (!extendsRef && topDefs.has(name) && this.isFlatReference(childVal)) {
            referenced.add(name);
          }
          if (isPlainObject(childVal)) scanControls(childVal);
        }
      }
    };

    for (const def of topOrder) {
      markLocalRef(def.extendsRef);
      scanControls(def.raw);
    }

    return topOrder.find(def => !referenced.has(def.name)) ?? topOrder[0];
  }

  private resolveLocalParentName(
    extendsRef: string,
    namespace: string,
    topDefs: Map<string, TopDef>
  ): string | null {
    const dot = extendsRef.indexOf(".");
    if (dot === -1) {
      return topDefs.has(extendsRef) ? extendsRef : null;
    }
    const refNs = extendsRef.slice(0, dot);
    const refName = extendsRef.slice(dot + 1);
    if (refNs === namespace && topDefs.has(refName)) return refName;
    return null;
  }

  private resolveControl(
    raw: Record<string, unknown>,
    extendsRef: string | null,
    namespace: string,
    topDefs: Map<string, TopDef>,
    visiting: Set<string>
  ): ResolvedControl {
    if (!extendsRef) return { merged: raw, externalExtends: null };

    const localName = this.resolveLocalParentName(extendsRef, namespace, topDefs);
    if (!localName) {
      return { merged: raw, externalExtends: extendsRef };
    }

    if (visiting.has(localName)) {
      return { merged: raw, externalExtends: null };
    }

    const parentDef = topDefs.get(localName);
    if (!parentDef) {
      return { merged: raw, externalExtends: extendsRef };
    }

    const nextVisiting = new Set(visiting);
    nextVisiting.add(localName);
    const resolvedParent = this.resolveControl(
      parentDef.raw,
      parentDef.extendsRef,
      namespace,
      topDefs,
      nextVisiting
    );

    return {
      merged: this.mergeControlObjects(resolvedParent.merged, raw),
      externalExtends: resolvedParent.externalExtends
    };
  }

  private mergeControlObjects(
    parent: Record<string, unknown>,
    child: Record<string, unknown>
  ): Record<string, unknown> {
    const merged: Record<string, unknown> = { ...parent, ...child };
    const parentControls = Array.isArray(parent["controls"]) ? parent["controls"] : null;
    const childControls = Array.isArray(child["controls"]) ? child["controls"] : null;

    if (parentControls && childControls) {
      merged["controls"] = this.mergeControlsArrays(parentControls, childControls);
    }

    return merged;
  }

  private mergeControlsArrays(parentControls: unknown[], childControls: unknown[]): unknown[] {
    const result: Array<Record<string, unknown>> = [];
    const indexByName = new Map<string, number>();

    for (const item of parentControls) {
      if (!isPlainObject(item)) continue;
      const keys = Object.keys(item);
      if (keys.length === 0) continue;
      const { name } = splitControlKey(keys[0]);
      indexByName.set(name, result.length);
      result.push({ ...item });
    }

    for (const item of childControls) {
      if (!isPlainObject(item)) continue;
      const keys = Object.keys(item);
      if (keys.length === 0) continue;
      const childKey = keys[0];
      const { name } = splitControlKey(childKey);
      const existingIdx = indexByName.get(name);
      if (existingIdx !== undefined) {
        const existingObj = result[existingIdx];
        const existingKey = Object.keys(existingObj)[0];
        const existingVal = existingObj[existingKey];
        const childVal = item[childKey];
        if (isPlainObject(existingVal) && isPlainObject(childVal)) {
          result[existingIdx] = { [childKey]: this.mergeControlObjects(existingVal, childVal) };
        } else {
          result[existingIdx] = { ...item };
        }
      } else {
        indexByName.set(name, result.length);
        result.push({ ...item });
      }
    }

    return result;
  }

  private buildNode(
    name: string,
    raw: Record<string, unknown>,
    externalExtends: string | null,
    parentSize: [number, number],
    inheritedVars: VariableScope,
    namespace: string,
    topDefs: Map<string, TopDef>,
    visiting: Set<string>,
    bindingsOut: Record<string, BindingDescriptor[]>,
    isRoot: boolean
  ): ElementNode {
    const localVars: VariableScope = { ...inheritedVars };
    for (const [key, value] of Object.entries(raw)) {
      if (key.startsWith("$")) localVars[key] = value;
    }

    const explicitType = typeof raw["type"] === "string" ? raw["type"] : null;
    const { typeId, rawType, implicitType } = this.resolveTypeId(explicitType, externalExtends);

    const props: Record<string, unknown> = {};
    const defaultSize: [number, number] = isRoot ? DEFAULT_ROOT_SIZE : DEFAULT_CONTROL_SIZE;

    for (const [key, value] of Object.entries(raw)) {
      if (STRUCTURAL_KEYS.has(key)) continue;

      if (key === "size") {
        const resolved = resolveTupleProperty(value, parentSize, defaultSize, localVars);
        props["size"] = resolved.value;
        if (resolved.expr) props[SIZE_EXPR_KEY] = resolved.expr;
        continue;
      }

      if (key === "offset") {
        const resolved = resolveTupleProperty(value, parentSize, DEFAULT_OFFSET, localVars);
        props["offset"] = resolved.value;
        if (resolved.expr) props[OFFSET_EXPR_KEY] = resolved.expr;
        continue;
      }

      props[key] = convertImportedProperty(key, value);
    }

    if (externalExtends) props[EXTENDS_KEY] = externalExtends;
    if (implicitType) props[IMPLICIT_TYPE_KEY] = true;
    if (rawType) props[RAW_TYPE_KEY] = rawType;

    const node = new ElementNode(typeId, name, props as Record<string, PropertyValue>);

    const parsedBindings = importBindingDescriptors(raw["bindings"]);
    if (parsedBindings.length > 0) {
      bindingsOut[node.id] = parsedBindings;
    }

    const childParentSize = (props["size"] as [number, number] | undefined) ?? parentSize;
    const controls = raw["controls"];
    if (Array.isArray(controls)) {
      for (const entry of controls) {
        if (!isPlainObject(entry)) continue;
        for (const [childKey, childVal] of Object.entries(entry)) {
          const { name: childName, extendsRef } = splitControlKey(childKey);
          const childInline = isPlainObject(childVal) ? childVal : {};

          let childResolved: ResolvedControl;
          let childVisiting = visiting;

          if (extendsRef) {
            const localParent = this.resolveLocalParentName(extendsRef, namespace, topDefs);
            childResolved = this.resolveControl(childInline, extendsRef, namespace, topDefs, visiting);
            if (localParent) {
              childVisiting = new Set(visiting);
              childVisiting.add(localParent);
            }
          } else if (topDefs.has(childName) && this.isFlatReference(childInline) && !visiting.has(childName)) {
            const topDef = topDefs.get(childName)!;
            childVisiting = new Set(visiting);
            childVisiting.add(childName);
            const resolvedTop = this.resolveControl(topDef.raw, topDef.extendsRef, namespace, topDefs, childVisiting);
            childResolved = {
              merged: this.mergeControlObjects(resolvedTop.merged, childInline),
              externalExtends: resolvedTop.externalExtends
            };
          } else {
            childResolved = { merged: childInline, externalExtends: null };
          }

          const childNode = this.buildNode(
            childName,
            childResolved.merged,
            childResolved.externalExtends,
            childParentSize,
            localVars,
            namespace,
            topDefs,
            childVisiting,
            bindingsOut,
            false
          );
          node.addChild(childNode);
        }
      }
    }

    return node;
  }

  private resolveTypeId(
    explicitType: string | null,
    externalExtends: string | null
  ): { typeId: string; rawType: string | null; implicitType: boolean } {
    if (!explicitType) {
      return {
        typeId: "panel",
        rawType: null,
        implicitType: externalExtends !== null
      };
    }

    const registry = ElementRegistry.get();
    const registered = registry.get(explicitType);
    if (registered) {
      return { typeId: registered.metadata().id, rawType: null, implicitType: false };
    }

    if (registry.list().length === 0 && KNOWN_BEDROCK_TYPES.has(explicitType)) {
      return { typeId: explicitType, rawType: null, implicitType: false };
    }

    return { typeId: "panel", rawType: explicitType, implicitType: false };
  }

  private isFlatReference(value: unknown): boolean {
    if (!isPlainObject(value)) return true;
    const keys = Object.keys(value);
    return keys.length === 0 || (keys.length === 1 && keys[0] === "type");
  }
}
