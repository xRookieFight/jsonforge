import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

export class BodyTooLargeError extends Error {
  public constructor(maxBytes: number) {
    super(`Request body exceeds the ${maxBytes} byte limit.`);
    this.name = "BodyTooLargeError";
  }
}

export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Constant-time verification of an Authorization: Bearer header. */
export function verifyBearerToken(
  authHeader: string | string[] | undefined,
  expectedToken: string
): boolean {
  if (!expectedToken || typeof authHeader !== "string") return false;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return false;
  const provided = match[1].trim();
  if (!provided) return false;
  return timingSafeEqual(sha256(provided), sha256(expectedToken));
}

/**
 * Validates the Host header against loopback names on the bound port to block
 * DNS rebinding attacks.
 */
export function validateHostHeader(hostHeader: string | undefined, expectedPort: number): boolean {
  if (!hostHeader || typeof hostHeader !== "string") return false;
  const normalized = hostHeader.trim().toLowerCase();
  return (
    normalized === `127.0.0.1:${expectedPort}` ||
    normalized === `localhost:${expectedPort}` ||
    normalized === `[::1]:${expectedPort}`
  );
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/**
 * Validates the Origin header when present. Non-browser MCP clients omit
 * Origin and are allowed; browser origins are restricted to HTTP loopback.
 */
export function validateOriginHeader(originHeader: string | string[] | undefined): boolean {
  if (originHeader === undefined) return true;
  if (Array.isArray(originHeader)) return false;
  const trimmed = originHeader.trim();
  if (!trimmed) return true;
  if (trimmed.toLowerCase() === "null") return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:") return false;
    if (parsed.username || parsed.password) return false;
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function readLimitedBody(
  req: IncomingMessage,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES
): Promise<string> {
  return new Promise((resolve, reject) => {
    const headerLen = req.headers["content-length"];
    if (headerLen !== undefined) {
      const parsedLen = Number(headerLen);
      if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
        req.resume();
        reject(new BodyTooLargeError(maxBytes));
        return;
      }
    }

    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on("data", (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      total += buf.length;
      if (total > maxBytes) {
        req.pause();
        fail(new BodyTooLargeError(maxBytes));
        return;
      }
      chunks.push(buf);
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });

    req.on("error", err => fail(err));
  });
}
