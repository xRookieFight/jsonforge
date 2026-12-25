import { afterEach, describe, expect, it } from "vitest";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  generateToken,
  validateHostHeader,
  validateOriginHeader,
  verifyBearerToken
} from "../../electron/mcp/security";
import { McpHttpServer } from "../../electron/mcp/McpHttpServer";

function rawRequest(
  port: number,
  options: {
    path?: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: options.path ?? "/mcp",
        method: options.method ?? "POST",
        headers: options.headers
      },
      res => {
        const chunks: Buffer[] = [];
        res.on("data", chunk => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8")
          });
        });
      }
    );
    req.on("error", reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

describe("MCP security helpers", () => {
  it("generates unique random tokens and verifies Bearer headers in constant time", () => {
    const t1 = generateToken();
    const t2 = generateToken();
    expect(t1.length).toBeGreaterThanOrEqual(32);
    expect(t1).not.toBe(t2);

    expect(verifyBearerToken(`Bearer ${t1}`, t1)).toBe(true);
    expect(verifyBearerToken(`bearer ${t1}`, t1)).toBe(true);
    expect(verifyBearerToken(undefined, t1)).toBe(false);
    expect(verifyBearerToken(`Basic ${t1}`, t1)).toBe(false);
    expect(verifyBearerToken(`Bearer ${t2}`, t1)).toBe(false);
    expect(verifyBearerToken(`Bearer ${t1}extra`, t1)).toBe(false);
    expect(verifyBearerToken("Bearer ", t1)).toBe(false);
    expect(verifyBearerToken(`Bearer ${t1}`, "")).toBe(false);
  });

  it("validates Host headers against loopback only", () => {
    expect(validateHostHeader("127.0.0.1:38421", 38421)).toBe(true);
    expect(validateHostHeader("localhost:38421", 38421)).toBe(true);
    expect(validateHostHeader("LOCALHOST:38421", 38421)).toBe(true);
    expect(validateHostHeader("[::1]:38421", 38421)).toBe(true);

    expect(validateHostHeader(undefined, 38421)).toBe(false);
    expect(validateHostHeader("127.0.0.1:9999", 38421)).toBe(false);
    expect(validateHostHeader("evil.com:38421", 38421)).toBe(false);
    expect(validateHostHeader("localhost.evil.com:38421", 38421)).toBe(false);
    expect(validateHostHeader("127.0.0.1", 38421)).toBe(false);
  });

  it("validates Origin headers against HTTP loopback or absence", () => {
    expect(validateOriginHeader(undefined)).toBe(true);
    expect(validateOriginHeader("http://127.0.0.1")).toBe(true);
    expect(validateOriginHeader("http://127.0.0.1:38421")).toBe(true);
    expect(validateOriginHeader("http://localhost:5173")).toBe(true);
    expect(validateOriginHeader("http://[::1]:38421")).toBe(true);

    expect(validateOriginHeader("null")).toBe(false);
    expect(validateOriginHeader("http://evil.com")).toBe(false);
    expect(validateOriginHeader("https://localhost:38421")).toBe(false);
    expect(validateOriginHeader("http://localhost.evil.com")).toBe(false);
    expect(validateOriginHeader("http://user:pass@localhost:38421")).toBe(false);
    expect(validateOriginHeader(["http://localhost"])).toBe(false);
  });
});

describe("McpHttpServer transport and security", () => {
  const servers: McpHttpServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.stop();
    }
  });

  it("enforces auth, Host, Origin, body limit, and works with the official MCP SDK client", async () => {
    const token = generateToken();
    const server = new McpHttpServer({
      port: 0,
      token,
      maxBodyBytes: 2048,
      invokeRenderer: async (method, params) => {
        if (method === "tools/list") {
          return {
            tools: [
              {
                name: "ping_test",
                description: "Test ping tool.",
                inputSchema: { type: "object", properties: { msg: { type: "string" } } }
              }
            ]
          };
        }
        return {
          content: [{ type: "text", text: JSON.stringify({ echoed: params?.arguments }) }]
        };
      }
    });
    servers.push(server);
    await server.start();

    const port = server.port;

    // Missing token -> 401
    const noAuth = await rawRequest(port, {
      headers: { Host: `127.0.0.1:${port}`, "Content-Type": "application/json" },
      body: "{}"
    });
    expect(noAuth.status).toBe(401);

    // Wrong token -> 401
    const badAuth = await rawRequest(port, {
      headers: {
        Host: `127.0.0.1:${port}`,
        Authorization: "Bearer wrong-token",
        "Content-Type": "application/json"
      },
      body: "{}"
    });
    expect(badAuth.status).toBe(401);

    // DNS rebinding Host -> 403
    const badHost = await rawRequest(port, {
      headers: {
        Host: `attacker.example:${port}`,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: "{}"
    });
    expect(badHost.status).toBe(403);

    // Bad Origin -> 403
    const badOrigin = await rawRequest(port, {
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: "https://evil.example",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: "{}"
    });
    expect(badOrigin.status).toBe(403);

    // Body too large -> 413
    const huge = await rawRequest(port, {
      headers: {
        Host: `127.0.0.1:${port}`,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: "x".repeat(4096)
    });
    expect(huge.status).toBe(413);

    // Unknown path -> 404
    const notFound = await rawRequest(port, {
      path: "/other",
      headers: { Host: `127.0.0.1:${port}`, Authorization: `Bearer ${token}` }
    });
    expect(notFound.status).toBe(404);

    // Official MCP SDK client connects cleanly with Bearer token.
    const client = new Client({ name: "vitest-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(server.url), {
      requestInit: {
        headers: { Authorization: `Bearer ${token}` }
      }
    });
    await client.connect(transport);

    const listed = await client.listTools();
    expect(listed.tools.map(t => t.name)).toEqual(["ping_test"]);

    const called = await client.callTool({ name: "ping_test", arguments: { msg: "hello" } });
    expect(called.content).toEqual([{ type: "text", text: JSON.stringify({ echoed: { msg: "hello" } }) }]);

    // Token rotation invalidates old sessions and old token.
    const nextToken = generateToken();
    await server.setToken(nextToken);
    await expect(client.listTools()).rejects.toThrow();

    await transport.close().catch(() => {});
  });
});
