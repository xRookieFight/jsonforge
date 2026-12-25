import { app, BrowserWindow, ipcMain } from "electron";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { CaptureRect, McpHttpServer } from "./McpHttpServer";
import { generateToken } from "./security";

export const DEFAULT_MCP_PORT = 38421;
const MIN_PORT = 1024;
const MAX_PORT = 65535;
const RENDERER_RPC_TIMEOUT_MS = 15_000;

export interface McpPersistedConfig {
  enabled: boolean;
  port: number;
  token: string;
}

export interface McpStatusPayload {
  available: boolean;
  enabled: boolean;
  running: boolean;
  host: string;
  port: number;
  url: string;
  token: string;
  error: string | null;
}

interface PendingRpc {
  resolve(value: unknown): void;
  reject(err: Error): void;
  timer: NodeJS.Timeout;
}

interface RendererRpcResponse {
  requestId: string;
  result?: unknown;
  error?: { code: number; message: string };
}

export function validatePort(port: unknown): number {
  const num = Number(port);
  if (!Number.isInteger(num) || num < MIN_PORT || num > MAX_PORT) {
    throw new Error(`Port must be an integer between ${MIN_PORT} and ${MAX_PORT}.`);
  }
  return num;
}

export class McpManager {
  private readonly getWindow: () => BrowserWindow | null;
  private readonly configPath: string;
  private readonly pending = new Map<string, PendingRpc>();

  private config: McpPersistedConfig = {
    enabled: false,
    port: DEFAULT_MCP_PORT,
    token: generateToken()
  };
  private server: McpHttpServer | null = null;
  private lastError: string | null = null;

  public constructor(getWindow: () => BrowserWindow | null) {
    this.getWindow = getWindow;
    this.configPath = join(app.getPath("userData"), "mcp-config.json");
  }

  public async init(): Promise<void> {
    await this.loadConfig();
    this.registerIpc();
    if (this.config.enabled) {
      await this.startServer();
    }
  }

  public status(): McpStatusPayload {
    const port = this.server?.running ? this.server.port : this.config.port;
    return {
      available: true,
      enabled: this.config.enabled,
      running: this.server?.running ?? false,
      host: McpHttpServer.HOST,
      port,
      url: `http://${McpHttpServer.HOST}:${port}${McpHttpServer.PATH}`,
      token: this.config.token,
      error: this.lastError
    };
  }

  public async stop(): Promise<void> {
    this.rejectAllPending("MCP server stopped.");
    if (this.server) {
      await this.server.stop();
      this.server = null;
    }
  }

  private registerIpc(): void {
    ipcMain.handle("mcp:getStatus", () => this.status());

    ipcMain.handle("mcp:setEnabled", async (_event, enabled: boolean) => {
      const next = Boolean(enabled);
      this.config.enabled = next;
      await this.saveConfig();
      if (next) await this.startServer();
      else await this.stopServer();
      this.broadcastStatus();
      return this.status();
    });

    ipcMain.handle("mcp:setPort", async (_event, rawPort: number) => {
      try {
        const nextPort = validatePort(rawPort);
        if (nextPort !== this.config.port) {
          this.config.port = nextPort;
          await this.saveConfig();
          if (this.config.enabled) {
            await this.stopServer();
            await this.startServer();
          } else {
            this.lastError = null;
          }
        }
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
      }
      this.broadcastStatus();
      return this.status();
    });

    ipcMain.handle("mcp:regenerateToken", async () => {
      this.config.token = generateToken();
      await this.saveConfig();
      if (this.server) {
        await this.server.setToken(this.config.token);
      }
      this.broadcastStatus();
      return this.status();
    });

    ipcMain.on("mcp:rpcResponse", (_event, payload: RendererRpcResponse) => {
      if (!payload || typeof payload.requestId !== "string") return;
      const entry = this.pending.get(payload.requestId);
      if (!entry) return;
      this.pending.delete(payload.requestId);
      clearTimeout(entry.timer);
      if (payload.error) {
        entry.reject(new Error(payload.error.message || "Renderer MCP error."));
      } else {
        entry.resolve(payload.result);
      }
    });
  }

  private broadcastStatus(): void {
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send("mcp:statusChanged", this.status());
    }
  }

  private async startServer(): Promise<void> {
    if (this.server?.running) return;
    this.lastError = null;
    const server = new McpHttpServer({
      port: this.config.port,
      token: this.config.token,
      version: app.getVersion(),
      invokeRenderer: (method, params) => this.invokeRenderer(method, params),
      captureCanvas: rect => this.captureCanvas(rect)
    });
    try {
      await server.start();
      this.server = server;
    } catch (err) {
      this.server = null;
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  private async stopServer(): Promise<void> {
    this.lastError = null;
    await this.stop();
  }

  private invokeRenderer(
    method: "tools/list" | "tools/call",
    params?: Record<string, unknown>
  ): Promise<unknown> {
    const win = this.getWindow();
    if (!win || win.isDestroyed() || win.webContents.isLoadingMainFrame()) {
      return Promise.reject(new Error("JsonForge editor window is not ready."));
    }

    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`Renderer MCP call "${method}" timed out after ${RENDERER_RPC_TIMEOUT_MS}ms.`));
      }, RENDERER_RPC_TIMEOUT_MS);

      this.pending.set(requestId, { resolve, reject, timer });
      win.webContents.send("mcp:rpcRequest", { requestId, method, params });
    });
  }

  private async captureCanvas(rect: CaptureRect): Promise<string> {
    const win = this.getWindow();
    if (!win || win.isDestroyed()) {
      throw new Error("JsonForge editor window is not open.");
    }
    const image = await win.webContents.capturePage({
      x: Math.max(0, Math.floor(rect.x)),
      y: Math.max(0, Math.floor(rect.y)),
      width: Math.max(1, Math.floor(rect.width)),
      height: Math.max(1, Math.floor(rect.height))
    });
    return image.toPNG().toString("base64");
  }

  private rejectAllPending(reason: string): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      this.pending.delete(id);
    }
  }

  private async loadConfig(): Promise<void> {
    try {
      const raw = await readFile(this.configPath, "utf8");
      const parsed = JSON.parse(raw) as Partial<McpPersistedConfig>;
      const port =
        typeof parsed.port === "number" && Number.isInteger(parsed.port) && parsed.port >= MIN_PORT && parsed.port <= MAX_PORT
          ? parsed.port
          : DEFAULT_MCP_PORT;
      const token = typeof parsed.token === "string" && parsed.token.length >= 16 ? parsed.token : generateToken();
      this.config = {
        enabled: parsed.enabled === true,
        port,
        token
      };
      if (token !== parsed.token) await this.saveConfig();
    } catch {
      this.config = {
        enabled: false,
        port: DEFAULT_MCP_PORT,
        token: generateToken()
      };
      await this.saveConfig();
    }
  }

  private async saveConfig(): Promise<void> {
    try {
      await mkdir(dirname(this.configPath), { recursive: true });
      await writeFile(this.configPath, JSON.stringify(this.config, null, 2), {
        encoding: "utf8",
        mode: 0o600
      });
      await chmod(this.configPath, 0o600).catch(() => {});
    } catch {
      // Config directory may be read-only in restricted sandboxes.
    }
  }
}
