import { ElementNode } from "../../element/ElementNode";

export interface SourceSpan {
  start: number;
  end: number;
}

export interface JsonAstNode {
  kind: "object" | "array" | "string" | "number" | "boolean" | "null";
  start: number;
  end: number;
  value?: unknown;
  properties?: JsonAstProperty[];
  items?: JsonAstNode[];
}

export interface JsonAstProperty {
  key: string;
  keyStart: number;
  keyEnd: number;
  value: JsonAstNode;
  start: number;
  end: number;
}

export interface BreadcrumbSegment {
  label: string;
  kind: "object" | "array" | "property" | "control";
  line: number;
  column: number;
  offset: number;
}

export interface ControlBlockLocation {
  rawKey: string;
  name: string;
  extendsRef: string | null;
  path: string[];
  siblingIndex: number;
  startOffset: number;
  endOffset: number;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  keyLine: number;
  keyStartColumn: number;
  keyEndColumn: number;
}

export interface LineIndex {
  offsetToPosition(offset: number): { line: number; column: number };
  positionToOffset(line: number, column: number): number;
}

/** Precomputes line start offsets for O(log N) offset <-> line/column conversion. */
export function buildLineIndex(text: string): LineIndex {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") starts.push(i + 1);
  }

  return {
    offsetToPosition(offset: number) {
      const clamped = Math.max(0, Math.min(offset, text.length));
      let lo = 0;
      let hi = starts.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid] <= clamped) lo = mid + 1;
        else hi = mid - 1;
      }
      const lineIdx = Math.max(0, hi);
      return { line: lineIdx + 1, column: clamped - starts[lineIdx] + 1 };
    },
    positionToOffset(line: number, column: number) {
      const lineIdx = Math.max(0, Math.min(line - 1, starts.length - 1));
      return Math.max(0, Math.min(text.length, starts[lineIdx] + Math.max(0, column - 1)));
    }
  };
}

/** Tolerant JSONC AST parser for editor breadcrumbs and control range mapping. */
export function parseJsoncAst(text: string): JsonAstNode | null {
  let i = 0;
  const len = text.length;

  const skipWsAndComments = () => {
    while (i < len) {
      const ch = text[i];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        i += 1;
        continue;
      }
      if (ch === "/" && i + 1 < len && text[i + 1] === "/") {
        i += 2;
        while (i < len && text[i] !== "\n" && text[i] !== "\r") i += 1;
        continue;
      }
      if (ch === "/" && i + 1 < len && text[i + 1] === "*") {
        i += 2;
        while (i < len && !(text[i] === "*" && i + 1 < len && text[i + 1] === "/")) i += 1;
        if (i < len) i += 2;
        continue;
      }
      break;
    }
  };

  const parseString = (): { value: string; start: number; end: number } | null => {
    skipWsAndComments();
    if (i >= len || text[i] !== "\"") return null;
    const start = i;
    i += 1;
    let raw = "\"";
    while (i < len) {
      const ch = text[i];
      raw += ch;
      if (ch === "\\" && i + 1 < len) {
        raw += text[i + 1];
        i += 2;
        continue;
      }
      i += 1;
      if (ch === "\"") break;
    }
    let value = raw.slice(1, raw.endsWith("\"") ? -1 : undefined);
    try {
      value = JSON.parse(raw) as string;
    } catch {
      // Keep raw substring if user is mid escape sequence.
    }
    return { value, start, end: i };
  };

  const parseValue = (): JsonAstNode | null => {
    skipWsAndComments();
    if (i >= len) return null;
    const ch = text[i];

    if (ch === "{") return parseObject();
    if (ch === "[") return parseArray();
    if (ch === "\"") {
      const str = parseString();
      if (!str) return null;
      return { kind: "string", start: str.start, end: str.end, value: str.value };
    }

    const start = i;
    if (text.startsWith("true", i)) {
      i += 4;
      return { kind: "boolean", start, end: i, value: true };
    }
    if (text.startsWith("false", i)) {
      i += 5;
      return { kind: "boolean", start, end: i, value: false };
    }
    if (text.startsWith("null", i)) {
      i += 4;
      return { kind: "null", start, end: i, value: null };
    }

    const numMatch = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i));
    if (numMatch) {
      i += numMatch[0].length;
      return { kind: "number", start, end: i, value: Number(numMatch[0]) };
    }

    return null;
  };

  const parseObject = (): JsonAstNode => {
    const start = i;
    i += 1;
    const properties: JsonAstProperty[] = [];

    while (i < len) {
      skipWsAndComments();
      if (i >= len) break;
      if (text[i] === "}") {
        i += 1;
        break;
      }
      if (text[i] === ",") {
        i += 1;
        continue;
      }

      const keyTok = parseString();
      if (!keyTok) {
        // Skip invalid token to recover partial AST while user is typing.
        i += 1;
        continue;
      }

      skipWsAndComments();
      if (i < len && text[i] === ":") {
        i += 1;
      } else {
        continue;
      }

      const val = parseValue();
      if (!val) continue;
      properties.push({
        key: keyTok.value,
        keyStart: keyTok.start,
        keyEnd: keyTok.end,
        value: val,
        start: keyTok.start,
        end: val.end
      });
    }

    return { kind: "object", start, end: i, properties };
  };

  const parseArray = (): JsonAstNode => {
    const start = i;
    i += 1;
    const items: JsonAstNode[] = [];

    while (i < len) {
      skipWsAndComments();
      if (i >= len) break;
      if (text[i] === "]") {
        i += 1;
        break;
      }
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      const val = parseValue();
      if (!val) {
        i += 1;
        continue;
      }
      items.push(val);
    }

    return { kind: "array", start, end: i, items };
  };

  return parseValue();
}

export function splitControlKey(rawKey: string): { name: string; extendsRef: string | null } {
  const at = rawKey.indexOf("@");
  if (at === -1) return { name: rawKey, extendsRef: null };
  const name = rawKey.slice(0, at);
  const extendsRef = rawKey.slice(at + 1).trim() || null;
  if (!name && extendsRef) {
    const dot = extendsRef.lastIndexOf(".");
    return { name: dot >= 0 ? extendsRef.slice(dot + 1) : extendsRef, extendsRef };
  }
  return { name, extendsRef };
}

/** Builds breadcrumb segments from the JSON root down to the cursor offset. */
export function findBreadcrumbsAtOffset(text: string, offset: number, ast?: JsonAstNode | null): BreadcrumbSegment[] {
  const root = ast !== undefined ? ast : parseJsoncAst(text);
  if (!root) return [];
  const lines = buildLineIndex(text);
  const out: BreadcrumbSegment[] = [];

  const walk = (node: JsonAstNode, parentKey: string | null) => {
    if (node.kind === "object" && node.properties) {
      for (const prop of node.properties) {
        if (offset >= prop.start && offset <= prop.end) {
          const pos = lines.offsetToPosition(prop.keyStart);
          const isControl =
            prop.value.kind === "object" &&
            (parentKey === null || parentKey === "controls");
          out.push({
            label: prop.key,
            kind: isControl ? "control" : "property",
            line: pos.line,
            column: pos.column,
            offset: prop.keyStart
          });
          walk(prop.value, prop.key);
          return;
        }
      }
    } else if (node.kind === "array" && node.items) {
      for (let idx = 0; idx < node.items.length; idx++) {
        const item = node.items[idx];
        if (offset >= item.start && offset <= item.end) {
          // For `controls` arrays, skip the `[index]` wrapper if the item is a single key control object.
          if (parentKey === "controls" && item.kind === "object" && item.properties?.length === 1) {
            walk(item, "controls");
            return;
          }
          const pos = lines.offsetToPosition(item.start);
          out.push({
            label: `[${idx}]`,
            kind: "array",
            line: pos.line,
            column: pos.column,
            offset: item.start
          });
          walk(item, parentKey);
          return;
        }
      }
    }
  };

  walk(root, null);
  return out;
}

/** Extracts source locations for every control block in a JSON UI document. */
export function indexControlBlocks(text: string, ast?: JsonAstNode | null): ControlBlockLocation[] {
  const root = ast !== undefined ? ast : parseJsoncAst(text);
  if (!root || root.kind !== "object" || !root.properties) return [];

  const lines = buildLineIndex(text);
  const blocks: ControlBlockLocation[] = [];

  const recordBlock = (prop: JsonAstProperty, parentPath: string[], siblingIndex: number) => {
    if (prop.value.kind !== "object") return;
    const { name, extendsRef } = splitControlKey(prop.key);
    const path = [...parentPath, name];
    const startPos = lines.offsetToPosition(prop.start);
    const endPos = lines.offsetToPosition(prop.end);
    const keyStart = lines.offsetToPosition(prop.keyStart);
    const keyEnd = lines.offsetToPosition(prop.keyEnd);

    blocks.push({
      rawKey: prop.key,
      name,
      extendsRef,
      path,
      siblingIndex,
      startOffset: prop.start,
      endOffset: prop.end,
      startLine: startPos.line,
      startColumn: startPos.column,
      endLine: endPos.line,
      endColumn: endPos.column,
      keyLine: keyStart.line,
      keyStartColumn: keyStart.column,
      keyEndColumn: keyEnd.column
    });

    const controlsProp = prop.value.properties?.find(p => p.key === "controls");
    if (controlsProp && controlsProp.value.kind === "array" && controlsProp.value.items) {
      let childIdx = 0;
      for (const item of controlsProp.value.items) {
        if (item.kind === "object" && item.properties) {
          for (const childProp of item.properties) {
            recordBlock(childProp, path, childIdx);
            childIdx += 1;
          }
        }
      }
    }
  };

  let topIdx = 0;
  for (const prop of root.properties) {
    if (prop.key === "namespace" || prop.key.startsWith("$")) continue;
    if (prop.value.kind === "object") {
      recordBlock(prop, [], topIdx);
      topIdx += 1;
    }
  }

  return blocks;
}

export interface ElementBlockMapping {
  byId: Map<string, ControlBlockLocation>;
  idByBlock: Map<ControlBlockLocation, string>;
}

/** Maps parsed JSON control blocks to ElementNode ids in the active tree. */
export function mapBlocksToElements(blocks: ControlBlockLocation[], root: ElementNode): ElementBlockMapping {
  const byId = new Map<string, ControlBlockLocation>();
  const idByBlock = new Map<ControlBlockLocation, string>();
  if (blocks.length === 0) return { byId, idByBlock };

  // Find root block: exact name match at depth 1, or first depth 1 block.
  const topBlocks = blocks.filter(b => b.path.length === 1);
  const rootBlock = topBlocks.find(b => b.name === root.name) ?? topBlocks[0];
  if (!rootBlock) return { byId, idByBlock };

  byId.set(root.id, rootBlock);
  idByBlock.set(rootBlock, root.id);

  // Build parent -> direct children index using block start/end containment.
  const childrenOf = new Map<ControlBlockLocation, ControlBlockLocation[]>();
  for (const block of blocks) {
    if (block === rootBlock) continue;
    let bestParent: ControlBlockLocation | null = null;
    for (const candidate of blocks) {
      if (candidate === block) continue;
      if (candidate.startOffset <= block.startOffset && candidate.endOffset >= block.endOffset) {
        if (!bestParent || (candidate.endOffset - candidate.startOffset) < (bestParent.endOffset - bestParent.startOffset)) {
          bestParent = candidate;
        }
      }
    }
    if (bestParent) {
      const list = childrenOf.get(bestParent) ?? [];
      list.push(block);
      childrenOf.set(bestParent, list);
    }
  }

  const walk = (node: ElementNode, block: ControlBlockLocation) => {
    const childBlocks = childrenOf.get(block) ?? [];
    const used = new Set<ControlBlockLocation>();

    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      let matched = childBlocks.find(b => !used.has(b) && b.name === child.name);
      if (!matched && childBlocks[i] && !used.has(childBlocks[i])) {
        matched = childBlocks[i];
      }
      if (matched) {
        used.add(matched);
        byId.set(child.id, matched);
        idByBlock.set(matched, child.id);
        walk(child, matched);
      }
    }
  };

  walk(root, rootBlock);
  return { byId, idByBlock };
}

/** Returns the innermost ElementNode id containing the given text offset. */
export function findElementIdAtOffset(
  blocks: ControlBlockLocation[],
  mapping: ElementBlockMapping,
  offset: number
): string | null {
  let best: ControlBlockLocation | null = null;
  for (const block of blocks) {
    if (!mapping.idByBlock.has(block)) continue;
    if (offset >= block.startOffset && offset <= block.endOffset) {
      if (!best || (block.endOffset - block.startOffset) < (best.endOffset - best.startOffset)) {
        best = block;
      }
    }
  }
  return best ? mapping.idByBlock.get(best) ?? null : null;
}
