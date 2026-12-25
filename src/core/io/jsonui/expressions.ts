import { AxisExprMeta, isAxisExprMeta } from "./meta";

export interface ResolvedTuple {
  value: [number, number];
  expr?: AxisExprMeta;
}

export type VariableScope = Record<string, unknown>;

const ROUND_FACTOR = 100;

function round2(n: number): number {
  return Math.round(n * ROUND_FACTOR) / ROUND_FACTOR;
}

/**
 * Resolves a single Bedrock size or offset axis expression to a finite number
 * against the parent box dimensions.
 */
export function resolveAxisExpr(
  raw: unknown,
  axis: 0 | 1,
  parentSize: [number, number],
  fallback: number,
  vars: VariableScope = {},
  seenVars: Set<string> = new Set()
): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : fallback;
  if (typeof raw !== "string") return fallback;

  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith("$")) {
    if (seenVars.has(trimmed)) return fallback;
    if (trimmed in vars) {
      const nextSeen = new Set(seenVars);
      nextSeen.add(trimmed);
      return resolveAxisExpr(vars[trimmed], axis, parentSize, fallback, vars, nextSeen);
    }
    return fallback;
  }

  if (trimmed === "fill") return parentSize[axis];
  if (trimmed === "default") return fallback;

  const terms = splitTerms(trimmed);
  if (terms.length === 0) return fallback;

  let total = 0;
  for (const { sign, token } of terms) {
    const val = evaluateTerm(token, axis, parentSize, fallback, vars, seenVars);
    if (val === null) return fallback;
    total += sign * val;
  }

  return Number.isFinite(total) ? round2(total) : fallback;
}

function splitTerms(expr: string): Array<{ sign: 1 | -1; token: string }> {
  const out: Array<{ sign: 1 | -1; token: string }> = [];
  let i = 0;
  const len = expr.length;

  while (i < len) {
    while (i < len && expr[i] === " ") i += 1;
    if (i >= len) break;

    let sign: 1 | -1 = 1;
    if (expr[i] === "+") {
      i += 1;
    } else if (expr[i] === "-") {
      sign = -1;
      i += 1;
    }

    while (i < len && expr[i] === " ") i += 1;
    const start = i;
    while (i < len && expr[i] !== "+" && expr[i] !== "-") {
      i += 1;
    }
    const token = expr.slice(start, i).trim();
    if (!token) return [];
    out.push({ sign, token });
  }

  return out;
}

function evaluateTerm(
  token: string,
  axis: 0 | 1,
  parentSize: [number, number],
  fallback: number,
  vars: VariableScope,
  seenVars: Set<string>
): number | null {
  if (token === "fill") return parentSize[axis];
  if (token === "default") return fallback;

  if (token.startsWith("$")) {
    if (seenVars.has(token) || !(token in vars)) return null;
    const nextSeen = new Set(seenVars);
    nextSeen.add(token);
    return resolveAxisExpr(vars[token], axis, parentSize, fallback, vars, nextSeen);
  }

  const pctMatch = /^([0-9]*\.?[0-9]+)%(cm|sm|c|x|y)?$/i.exec(token);
  if (pctMatch) {
    const num = Number.parseFloat(pctMatch[1]);
    if (!Number.isFinite(num)) return null;
    const unit = (pctMatch[2] ?? "").toLowerCase();
    const base =
      unit === "x"
        ? parentSize[0]
        : unit === "y"
          ? parentSize[1]
          : parentSize[axis];
    return (num / 100) * base;
  }

  const pxMatch = /^([0-9]*\.?[0-9]+)(px)?$/i.exec(token);
  if (pxMatch) {
    const num = Number.parseFloat(pxMatch[1]);
    return Number.isFinite(num) ? num : null;
  }

  return null;
}

/**
 * Resolves a Bedrock `size` or `offset` property into a numeric tuple for the
 * canvas and records the original string expression when any axis is non numeric.
 */
export function resolveTupleProperty(
  raw: unknown,
  parentSize: [number, number],
  fallback: [number, number],
  vars: VariableScope = {}
): ResolvedTuple {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("$") && trimmed in vars) {
      const deref = vars[trimmed];
      if (Array.isArray(deref) && deref.length >= 2) {
        const inner = resolveTupleProperty(deref, parentSize, fallback, vars);
        return {
          value: inner.value,
          expr: { raw, resolved: [...inner.value] as [number, number] }
        };
      }
    }
    const w = resolveAxisExpr(raw, 0, parentSize, fallback[0], vars);
    const h = resolveAxisExpr(raw, 1, parentSize, fallback[1], vars);
    const resolved: [number, number] = [w, h];
    return {
      value: resolved,
      expr: { raw, resolved: [...resolved] as [number, number] }
    };
  }

  if (Array.isArray(raw) && raw.length >= 2) {
    const rawX = raw[0];
    const rawY = raw[1];
    const x = resolveAxisExpr(rawX, 0, parentSize, fallback[0], vars);
    const y = resolveAxisExpr(rawY, 1, parentSize, fallback[1], vars);
    const resolved: [number, number] = [x, y];
    const hasExpr = typeof rawX === "string" || typeof rawY === "string";
    if (hasExpr) {
      const rawTuple: [string | number, string | number] = [
        typeof rawX === "string" || typeof rawX === "number" ? rawX : x,
        typeof rawY === "string" || typeof rawY === "number" ? rawY : y
      ];
      return {
        value: resolved,
        expr: { raw: rawTuple, resolved: [...resolved] as [number, number] }
      };
    }
    return { value: resolved };
  }

  return { value: [...fallback] as [number, number] };
}

/**
 * Restores original string expressions on export unless the numeric axis value
 * was modified on the canvas after import.
 */
export function exportTupleProperty(numeric: unknown, exprMeta: unknown): unknown {
  if (!isAxisExprMeta(exprMeta)) return numeric;
  if (!Array.isArray(numeric) || numeric.length < 2) return exprMeta.raw;

  const curX = numeric[0];
  const curY = numeric[1];
  const [resX, resY] = exprMeta.resolved;

  if (typeof exprMeta.raw === "string") {
    return curX === resX && curY === resY ? exprMeta.raw : [curX, curY];
  }

  const outX = typeof exprMeta.raw[0] === "string" && curX === resX ? exprMeta.raw[0] : curX;
  const outY = typeof exprMeta.raw[1] === "string" && curY === resY ? exprMeta.raw[1] : curY;
  return [outX, outY];
}
