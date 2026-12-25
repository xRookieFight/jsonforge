/**
 * Internal metadata keys stored on ElementNode.properties for JSON UI round trips.
 *
 * All keys use the `__jf_` prefix so exporters and serializers can skip them
 * without colliding with Bedrock JSON UI properties or `$variables`.
 */

/**
 * Stores the original JSON UI `size` expression (such as `["100%", "100% - 4px"]`
 * or `"$box_size"`) alongside the numeric tuple resolved on import for the canvas.
 * Export uses each original axis expression until the canvas changes that axis.
 */
export const SIZE_EXPR_KEY = "__jf_size_expr";

/**
 * Stores the original JSON UI `offset` expression alongside the numeric tuple
 * resolved on import for the canvas. Export uses each original axis expression
 * until the canvas changes that axis.
 */
export const OFFSET_EXPR_KEY = "__jf_offset_expr";

/**
 * Preserves an unresolved external parent reference from `"name@namespace.parent"`
 * so export writes the control key back with `@namespace.parent`.
 */
export const EXTENDS_KEY = "__jf_extends";

/**
 * Marks that `typeId` was inferred as a fallback for an external `@parent` control
 * with no explicit `"type"` field, so export does not inject a synthetic `"type"`.
 */
export const IMPLICIT_TYPE_KEY = "__jf_implicit_type";

/**
 * Preserves an unregistered Bedrock control `type` (for example `"edit_box"` or
 * `"screen"`) while the canvas falls back to `"panel"` rendering.
 */
export const RAW_TYPE_KEY = "__jf_raw_type";

/**
 * Preserves top level `$variables` declared beside `"namespace"` on the root node
 * so they survive an import and export round trip.
 */
export const FILE_VARS_KEY = "__jf_file_vars";

export const INTERNAL_KEY_PREFIX = "__jf_";

export interface AxisExprMeta {
  /** Original JSON UI tuple or variable reference as written in source. */
  raw: [string | number, string | number] | string;
  /** Numeric tuple computed during import to detect subsequent canvas edits. */
  resolved: [number, number];
}

export function isInternalKey(key: string): boolean {
  return key.startsWith(INTERNAL_KEY_PREFIX);
}

export function isAxisExprMeta(value: unknown): value is AxisExprMeta {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  const raw = candidate["raw"];
  const resolved = candidate["resolved"];
  const validRaw =
    typeof raw === "string" ||
    (Array.isArray(raw) && raw.length === 2 && raw.every(v => typeof v === "string" || typeof v === "number"));
  const validResolved =
    Array.isArray(resolved) &&
    resolved.length === 2 &&
    typeof resolved[0] === "number" &&
    typeof resolved[1] === "number";
  return validRaw && validResolved;
}
