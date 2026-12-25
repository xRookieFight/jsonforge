import { createServer, IncomingMessage, Server as HttpServer, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  isInitializeRequest
} from "@modelcontextprotocol/sdk/types.js";
import {
  BodyTooLargeError,
  DEFAULT_MAX_BODY_BYTES,
  readLimitedBody,
  validateHostHeader,
  validateOriginHeader,
  verifyBearerToken
} from "./security";

export interface CaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface McpHttpServerOptions {
  port: number;
  token: string;
  version?: string;
  maxBodyBytes?: number;
  maxSessions?: number;
  invokeRenderer: (
    method: "tools/list" | "tools/call",
    params?: Record<string, unknown>
  ) => Promise<unknown>;
  captureCanvas?: (rect: CaptureRect) => Promise<string>;
}

interface ActiveSession {
  server: Server;
  transport: StreamableHTTPServerTransport;
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers?: Record<string, string>): void {
  if (res.headersSent) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
    ...headers
  });
  res.end(payload);
}

function formatListenError(err: NodeJS.ErrnoException, port: number): string {
  if (err.code === "EADDRINUSE") return `Port ${port} is already in use.`;
  if (err.code === "EACCES") return `Permission denied for port ${port}.`;
  return err.message || "Failed to start MCP server.";
}

export class McpHttpServer {
  public static readonly HOST = "127.0.0.1";
  public static readonly PATH = "/mcp";

  private readonly version: string;
  private readonly maxBodyBytes: number;
  private readonly maxSessions: number;
  private readonly invokeRenderer: McpHttpServerOptions["invokeRenderer"];
  private readonly captureCanvas?: McpHttpServerOptions["captureCanvas"];

  private token: string;
  private requestedPort: number;
  private boundPort: number;
  private httpServer: HttpServer | null = null;
  private readonly sessions = new Map<string, ActiveSession>();

  public constructor(options: McpHttpServerOptions) {
    this.requestedPort = options.port;
    this.boundPort = options.port;
    this.token = options.token;
    this.version = options.version ?? "dev";
    this.maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
    this.maxSessions = options.maxSessions ?? 32;
    this.invokeRenderer = options.invokeRenderer;
    this.captureCanvas = options.captureCanvas;
  }

  public get port(): number {
    return this.boundPort;
  }

  public get running(): boolean {
    return this.httpServer !== null && this.httpServer.listening;
  }

  public get url(): string {
    return `http://${McpHttpServer.HOST}:${this.boundPort}${McpHttpServer.PATH}`;
  }

  /** Replaces the bearer token and drops open sessions using the old token. */
  public async setToken(nextToken: string): Promise<void> {
    this.token = nextToken;
    await this.closeAllSessions();
  }

  public async start(): Promise<void> {
    if (this.running) return;
    const server = createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });

    await new Promise<void>((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException) => {
        server.removeListener("listening", onListening);
        reject(new Error(formatListenError(err, this.requestedPort)));
      };
      const onListening = () => {
        server.removeListener("error", onError);
        const addr = server.address() as AddressInfo | null;
        this.boundPort = addr?.port ?? this.requestedPort;
        this.httpServer = server;
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(this.requestedPort, McpHttpServer.HOST);
    });
  }

  public async stop(): Promise<void> {
    await this.closeAllSessions();
    const server = this.httpServer;
    this.httpServer = null;
    if (!server) return;
    await new Promise<void>(resolve => {
      server.close(() => resolve());
      if (typeof server.closeAllConnections === "function") {
        server.closeAllConnections();
      }
    });
  }

  private async closeAllSessions(): Promise<void> {
    const active = [...this.sessions.values()];
    this.sessions.clear();
    await Promise.allSettled(
      active.map(async session => {
        await session.transport.close();
        await session.server.close();
      })
    );
  }

  private createMcpServer(): Server {
    const server = new Server(
      { name: "jsonforge", version: this.version },
      { capabilities: { tools: {} } }
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => {
      const result = (await this.invokeRenderer("tools/list")) as { tools?: unknown[] };
      return { tools: Array.isArray(result?.tools) ? result.tools : [] } as never;
    });

    server.setRequestHandler(CallToolRequestSchema, async request => {
      const raw = (await this.invokeRenderer("tools/call", {
        name: request.params.name,
        arguments: request.params.arguments ?? {}
      })) as {
        content?: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
        isError?: boolean;
        _captureRect?: CaptureRect;
      };

      const content = Array.isArray(raw?.content) ? [...raw.content] : [];
      if (raw?._captureRect && !raw.isError) {
        if (!this.captureCanvas) {
          return {
            isError: true,
            content: [{ type: "text", text: "Canvas capture is unavailable in this environment." }]
          };
        }
        const pngBase64 = await this.captureCanvas(raw._captureRect);
        content.unshift({
          type: "image",
          data: pngBase64,
          mimeType: "image/png"
        });
      }

      return {
        content,
        ...(raw?.isError ? { isError: true } : {})
      } as never;
    });

    return server;
  }

  private async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const pathname = (req.url ?? "/").split("?")[0];
    if (pathname !== McpHttpServer.PATH) {
      sendJson(res, 404, { error: "Not found." });
      return;
    }

    if (!validateHostHeader(req.headers.host, this.boundPort)) {
      sendJson(res, 403, { error: "Forbidden host." });
      return;
    }

    if (!validateOriginHeader(req.headers.origin)) {
      sendJson(res, 403, { error: "Forbidden origin." });
      return;
    }

    if (!verifyBearerToken(req.headers.authorization, this.token)) {
      sendJson(
        res,
        401,
        { error: "Unauthorized. Provide a valid Bearer token." },
        { "WWW-Authenticate": "Bearer" }
      );
      return;
    }

    const method = req.method ?? "GET";
    if (method !== "POST" && method !== "GET" && method !== "DELETE") {
      sendJson(res, 405, { error: "Method not allowed." }, { Allow: "GET, POST, DELETE" });
      return;
    }

    let parsedBody: unknown = undefined;
    if (method === "POST") {
      let rawBody: string;
      try {
        rawBody = await readLimitedBody(req, this.maxBodyBytes);
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          sendJson(res, 413, { error: err.message });
          return;
        }
        sendJson(res, 400, { error: "Failed to read request body." });
        return;
      }

      try {
        parsedBody = rawBody.length > 0 ? JSON.parse(rawBody) : undefined;
      } catch {
        sendJson(res, 400, {
          jsonrpc: "2.0",
          error: { code: -32700, message: "Parse error: invalid JSON." },
          id: null
        });
        return;
      }
    }

    const rawSessionId = req.headers["mcp-session-id"];
    const sessionId = typeof rawSessionId === "string" ? rawSessionId : undefined;

    if (sessionId) {
      const existing = this.sessions.get(sessionId);
      if (!existing) {
        sendJson(res, 404, {
          jsonrpc: "2.0",
          error: { code: -32001, message: "Session not found." },
          id: null
        });
        return;
      }
      try {
        await existing.transport.handleRequest(req, res, parsedBody);
      } catch (err) {
        sendJson(res, 500, {
          jsonrpc: "2.0",
          error: { code: -32603, message: err instanceof Error ? err.message : "Internal server error." },
          id: null
        });
      }
      return;
    }

    if (method === "POST" && isInitializeRequest(parsedBody)) {
      if (this.sessions.size >= this.maxSessions) {
        sendJson(res, 503, { error: "Too many active MCP sessions." });
        return;
      }

      const mcpServer = this.createMcpServer();
      let initializedId: string | null = null;
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: id => {
          initializedId = id;
          this.sessions.set(id, { server: mcpServer, transport });
        }
      });

      transport.onclose = () => {
        if (initializedId) this.sessions.delete(initializedId);
      };

      try {
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res, parsedBody);
      } catch (err) {
        if (initializedId) this.sessions.delete(initializedId);
        await transport.close().catch(() => {});
        await mcpServer.close().catch(() => {});
        sendJson(res, 500, {
          jsonrpc: "2.0",
          error: { code: -32603, message: err instanceof Error ? err.message : "Internal server error." },
          id: null
        });
      }
      return;
    }

    sendJson(res, 400, {
      jsonrpc: "2.0",
      error: { code: -32000, message: "Bad Request: missing session id or initialize request." },
      id: null
    });
  }
}
