import { ElementRegistry } from "../element/ElementRegistry";
import { ANCHOR_FRACTIONS } from "../layout";
import { PropertyDescriptor, PropertyValue } from "../property/base/PropertyType";
import { BindingDescriptor } from "../services/BindingService";
import { nanoid } from "nanoid";

const VALID_ANCHORS = new Set(Object.keys(ANCHOR_FRACTIONS));

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateVec2(key: string, value: unknown): [number, number] {
  if (!Array.isArray(value) || value.length !== 2 || !isFiniteNumber(value[0]) || !isFiniteNumber(value[1])) {
    throw new Error(`Property "${key}" must be a 2-number array [x, y].`);
  }
  if (key === "size" && (value[0] <= 0 || value[1] <= 0)) {
    throw new Error(`Property "size" values must be greater than 0.`);
  }
  if (key === "grid_dimensions") {
    if (!Number.isInteger(value[0]) || !Number.isInteger(value[1]) || value[0] < 1 || value[1] < 1) {
      throw new Error(`Property "grid_dimensions" must be positive integers [columns, rows].`);
    }
  }
  if (key === "grid_position") {
    if (!Number.isInteger(value[0]) || !Number.isInteger(value[1]) || value[0] < 0 || value[1] < 0) {
      throw new Error(`Property "grid_position" must be non-negative integers [column, row].`);
    }
  }
  return [value[0], value[1]];
}

function validateVec4(key: string, value: unknown): [number, number, number, number] {
  if (
    !Array.isArray(value) ||
    value.length !== 4 ||
    !value.every(isFiniteNumber)
  ) {
    throw new Error(`Property "${key}" must be a 4-number array.`);
  }
  return [value[0], value[1], value[2], value[3]];
}

function validatePropertyValue(descriptor: PropertyDescriptor, value: unknown): PropertyValue {
  const { key, kind, options, min, max } = descriptor;
  switch (kind) {
    case "string":
    case "texture":
      if (typeof value !== "string") throw new Error(`Property "${key}" must be a string.`);
      return value;
    case "color":
      if (typeof value !== "string" || !/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value)) {
        throw new Error(`Property "${key}" must be a hex color like "#ffffff".`);
      }
      return value;
    case "number":
      if (!isFiniteNumber(value)) throw new Error(`Property "${key}" must be a finite number.`);
      if (min !== undefined && value < min) throw new Error(`Property "${key}" must be at least ${min}.`);
      if (max !== undefined && value > max) throw new Error(`Property "${key}" must be at most ${max}.`);
      return value;
    case "boolean":
      if (typeof value !== "boolean") throw new Error(`Property "${key}" must be a boolean.`);
      return value;
    case "vec2":
      return validateVec2(key, value);
    case "vec4":
      return validateVec4(key, value);
    case "enum":
      if (typeof value !== "string" || (options && !options.includes(value))) {
        throw new Error(`Property "${key}" must be one of: ${(options ?? []).join(", ")}.`);
      }
      return value;
    case "anchor":
      if (typeof value !== "string" || !VALID_ANCHORS.has(value)) {
        throw new Error(`Property "${key}" must be a valid anchor (${[...VALID_ANCHORS].join(", ")}).`);
      }
      return value;
    case "stringArray":
      if (!Array.isArray(value) || !value.every(item => typeof item === "string")) {
        throw new Error(`Property "${key}" must be an array of strings.`);
      }
      return [...value];
    default:
      throw new Error(`Property "${key}" has unsupported kind "${kind}".`);
  }
}

/**
 * Validates a property patch against the element type schema before mutation.
 * Also allows `grid_position` for elements placed inside a grid.
 */
export function validateElementProperties(
  typeId: string,
  properties: Record<string, unknown>
): Record<string, PropertyValue> {
  const type = ElementRegistry.get().get(typeId);
  if (!type) throw new Error(`Unknown element type "${typeId}".`);
  const schema = type.schema();
  const validated: Record<string, PropertyValue> = {};

  for (const [key, value] of Object.entries(properties)) {
    if (key === "grid_position") {
      validated[key] = value === null ? null : validateVec2(key, value);
      continue;
    }
    const descriptor = schema.get(key);
    if (!descriptor) {
      const validKeys = [...schema.list().map(d => d.key), "grid_position"];
      throw new Error(`Unknown property "${key}" for "${typeId}". Valid keys: ${validKeys.join(", ")}.`);
    }
    validated[key] = validatePropertyValue(descriptor, value);
  }
  return validated;
}

export interface RawBindingInput {
  id?: string;
  binding_name?: string;
  binding_type?: "global" | "view" | "collection" | "collection_details" | "none";
  source_property_name?: string;
  target_property_name?: string;
  source_control_name?: string;
  binding_collection_name?: string;
  binding_name_override?: string;
  binding_condition?: string;
}

export function normalizeBindingInput(input: RawBindingInput): BindingDescriptor {
  const bindingType = input.binding_type;
  const bindingName = input.binding_name ?? "";
  if (bindingType === "view") {
    if (!input.source_property_name) {
      throw new Error(`View binding requires "source_property_name".`);
    }
  } else if (bindingType !== "collection_details" && !bindingName) {
    throw new Error(`Binding requires "binding_name".`);
  }
  const descriptor: BindingDescriptor = {
    id: input.id && input.id.trim() ? input.id : nanoid(8),
    binding_name: bindingName
  };
  if (bindingType !== undefined) descriptor.binding_type = bindingType;
  if (input.source_property_name !== undefined) descriptor.source_property_name = input.source_property_name;
  if (input.target_property_name !== undefined) descriptor.target_property_name = input.target_property_name;
  if (input.source_control_name !== undefined) descriptor.source_control_name = input.source_control_name;
  if (input.binding_collection_name !== undefined) descriptor.binding_collection_name = input.binding_collection_name;
  if (input.binding_name_override !== undefined) descriptor.binding_name_override = input.binding_name_override;
  if (input.binding_condition !== undefined) descriptor.binding_condition = input.binding_condition;
  return descriptor;
}
