/**
 * Strips `//` and block comments plus trailing commas while keeping line and
 * column offsets intact for accurate syntax error reporting.
 */
export function stripJsonc(text: string): string {
  const withoutComments = stripComments(text);
  return stripTrailingCommas(withoutComments);
}

function stripComments(text: string): string {
  let out = "";
  let i = 0;
  const len = text.length;
  let inString = false;

  while (i < len) {
    const ch = text[i];

    if (inString) {
      out += ch;
      if (ch === "\\" && i + 1 < len) {
        out += text[i + 1];
        i += 2;
        continue;
      }
      if (ch === "\"") inString = false;
      i += 1;
      continue;
    }

    if (ch === "\"") {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && i + 1 < len && text[i + 1] === "/") {
      out += "  ";
      i += 2;
      while (i < len && text[i] !== "\n" && text[i] !== "\r") {
        out += " ";
        i += 1;
      }
      continue;
    }

    if (ch === "/" && i + 1 < len && text[i + 1] === "*") {
      out += "  ";
      i += 2;
      let closed = false;
      while (i < len) {
        if (text[i] === "*" && i + 1 < len && text[i + 1] === "/") {
          out += "  ";
          i += 2;
          closed = true;
          break;
        }
        out += text[i] === "\n" || text[i] === "\r" ? text[i] : " ";
        i += 1;
      }
      if (!closed) {
        throw new SyntaxError("Unterminated block comment in JSON");
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function stripTrailingCommas(text: string): string {
  const chars = text.split("");
  const len = chars.length;
  let i = 0;
  let inString = false;

  while (i < len) {
    const ch = chars[i];

    if (inString) {
      if (ch === "\\" && i + 1 < len) {
        i += 2;
        continue;
      }
      if (ch === "\"") inString = false;
      i += 1;
      continue;
    }

    if (ch === "\"") {
      inString = true;
      i += 1;
      continue;
    }

    if (ch === ",") {
      let j = i + 1;
      while (j < len && isWhitespace(chars[j])) j += 1;
      if (j < len && (chars[j] === "}" || chars[j] === "]")) {
        chars[i] = " ";
      }
    }

    i += 1;
  }

  return chars.join("");
}

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

/** Parses Bedrock JSON UI text with comments and trailing commas supported. */
export function parseJsonc(text: string): unknown {
  const cleaned = stripJsonc(text);
  return JSON.parse(cleaned);
}
