interface JsonForgeApi {
  platform: "electron";
  fs: {
    readFile(path: string, encoding?: BufferEncoding): Promise<string>;
    writeFile(path: string, data: string): Promise<void>;
    writeBinaryFile(path: string, data: Uint8Array): Promise<void>;
    mkdir(path: string): Promise<void>;
    readdir(path: string): Promise<Array<{ name: string; isDirectory: boolean; isFile: boolean }>>;
    stat(path: string): Promise<{ size: number; mtimeMs: number; isDir: boolean }>;
    rm(path: string): Promise<void>;
  };
  worlds: {
    list(): Promise<Array<{ path: string; name: string; folder: string }>>;
  };
  dialog: {
    openFile(filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null>;
    openDirectory(): Promise<string | null>;
    saveFile(defaultPath?: string, filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null>;
  };
  file: {
    consumeOpenRequest(): Promise<string | null>;
    onOpenRequest(handler: (path: string) => void): () => void;
  };
  menu: {
    on(channel: string, handler: () => void): () => void;
  };
  discord: {
    setActivity(activity: {
      state?: string;
      details?: string;
      startTimestamp?: number;
      largeImageKey?: string;
      largeImageText?: string;
      smallImageKey?: string;
      smallImageText?: string;
    }): Promise<void>;
    setIdle(): Promise<void>;
  };
  mcp: {
    getStatus(): Promise<{
      available: boolean;
      enabled: boolean;
      running: boolean;
      host: string;
      port: number;
      url: string;
      token: string;
      error: string | null;
    }>;
    setEnabled(enabled: boolean): Promise<{
      available: boolean;
      enabled: boolean;
      running: boolean;
      host: string;
      port: number;
      url: string;
      token: string;
      error: string | null;
    }>;
    setPort(port: number): Promise<{
      available: boolean;
      enabled: boolean;
      running: boolean;
      host: string;
      port: number;
      url: string;
      token: string;
      error: string | null;
    }>;
    regenerateToken(): Promise<{
      available: boolean;
      enabled: boolean;
      running: boolean;
      host: string;
      port: number;
      url: string;
      token: string;
      error: string | null;
    }>;
    onStatusChanged(handler: (status: {
      available: boolean;
      enabled: boolean;
      running: boolean;
      host: string;
      port: number;
      url: string;
      token: string;
      error: string | null;
    }) => void): () => void;
    onRpcRequest(handler: (request: {
      requestId: string;
      method: "tools/list" | "tools/call";
      params?: Record<string, unknown>;
    }) => void): () => void;
    sendRpcResponse(response: {
      requestId: string;
      result?: unknown;
      error?: { code: number; message: string };
    }): void;
  };
}

interface Window {
  jsonforge?: JsonForgeApi;
}
