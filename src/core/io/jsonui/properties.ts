import { nanoid } from "nanoid";
import { BindingDescriptor } from "../../services/BindingService";
import { isInternalKey } from "./meta";

/** Converts `#rrggbb` or `#rgb` hex strings into Bedrock `[r, g, b]` floats. */
export function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace("#", "").trim();
  let expanded = clean;
  if (clean.length === 3) {
    expanded = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  if (expanded.length !== 6 && expanded.length !== 8) return null;
  const value = Number.parseInt(expanded.slice(0, 6), 16);
  if (Number.isNaN(value)) return null;
  return [
    Math.round(((value >> 16) & 255) / 2.55) / 100,
    Math.round(((value >> 8) & 255) / 2.55) / 100,
    Math.round((value & 255) / 2.55) / 100
  ];
}

/** Converts Bedrock `[r, g, b]` floats (0..1) or 0..255 ints into `#rrggbb`. */
export function rgbToHex(value: unknown): string | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const nums = value.slice(0, 3);
  if (!nums.every(v => typeof v === "number" && Number.isFinite(v))) return null;

  const isUnit = nums.every(v => v >= 0 && v <= 1);
  const bytes = nums.map(v => {
    const scaled = isUnit ? Math.round(v * 255) : Math.round(v);
    return Math.max(0, Math.min(255, scaled));
  });
  return "#" + bytes.map(b => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Sanitizes an editor property value into what Bedrock JSON UI accepts,
 * matching the conventions of ScreenSerializer.
 */
export function sanitizePropertyForExport(key: string, value: unknown): unknown {
  if (isInternalKey(key)) return undefined;
  if (value === undefined || value === null) return undefined;
  // Preserve $variables as written, including empty strings, arrays and booleans.
  if (key.startsWith("$")) return value;
  if (typeof value === "string" && value === "") return undefined;
  if (Array.isArray(value) && value.length === 0) return undefined;

  if (key === "color" && typeof value === "string") {
    if (value.startsWith("$")) return value;
    return hexToRgb(value) ?? undefined;
  }

  if (key === "tiled") {
    if (value === "none" || value === false) return undefined;
    if (value === "x" || value === "y") return value;
    if (value === "both" || value === true) return true;
    return value;
  }

  if ((key === "uv" || key === "uv_size") && Array.isArray(value)) {
    return value.some(v => v !== 0) ? value : undefined;
  }

  if (key === "nineslice_size" && Array.isArray(value)) {
    return value.some(v => v !== 0) ? value : undefined;
  }

  if (key === "font_scale_factor" && value === 1) return undefined;
  if (key === "alpha" && value === 1) return undefined;
  if (key === "grayscale" && value === false) return undefined;
  if (key === "localize" && value === false) return undefined;
  if (key === "enabled" && value === true) return undefined;
  if (key === "propagate_alpha" && value === true) return undefined;
  if (key === "clips_children" && value === false) return undefined;

  return value;
}

/** Converts imported Bedrock JSON UI property values into editor representations. */
export function convertImportedProperty(key: string, value: unknown): unknown {
  if (key === "color") {
    const hex = rgbToHex(value);
    if (hex) return hex;
    return value;
  }

  if (key === "tiled") {
    if (value === true) return "both";
    if (value === false) return "none";
    return value;
  }

  return value;
}

const VALID_BINDING_TYPES = new Set(["global", "view", "collection", "collection_details", "none"]);

/** Exports every populated binding field (excluding the editor internal id). */
export function exportBindingDescriptor(binding: BindingDescriptor): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(binding)) {
    if (key === "id") continue;
    if (value === undefined || value === null || value === "") continue;
    out[key] = value;
  }
  return out;
}

/** Parses a JSON UI `bindings` array into editor BindingDescriptors. */
export function importBindingDescriptors(raw: unknown): BindingDescriptor[] {
  if (!Array.isArray(raw)) return [];
  const out: BindingDescriptor[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const src = item as Record<string, unknown>;
    const desc: BindingDescriptor & Record<string, unknown> = {
      id: nanoid(8),
      binding_name: typeof src["binding_name"] === "string" ? src["binding_name"] : ""
    };
    for (const [key, value] of Object.entries(src)) {
      if (key === "id" || key === "binding_name") continue;
      if (value === undefined || value === null) continue;
      if (key === "binding_type") {
        if (typeof value === "string" && VALID_BINDING_TYPES.has(value)) {
          desc.binding_type = value as BindingDescriptor["binding_type"];
        }
        continue;
      }
      desc[key] = value;
    }
    out.push(desc);
  }
  return out;
}
