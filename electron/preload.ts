import { contextBridge, ipcRenderer } from "electron";

const bridge = {
  platform: "electron" as const,

  fs: {
    readFile: (path: string, encoding?: BufferEncoding): Promise<string> =>
      ipcRenderer.invoke("fs:readFile", path, encoding),
    writeFile: (path: string, data: string): Promise<void> =>
      ipcRenderer.invoke("fs:writeFile", path, data),
    mkdir: (path: string): Promise<void> => ipcRenderer.invoke("fs:mkdir", path),
    readdir: (path: string): Promise<Array<{ name: string; isDirectory: boolean; isFile: boolean }>> =>
      ipcRenderer.invoke("fs:readdir", path),
    stat: (path: string): Promise<{ size: number; mtimeMs: number; isDir: boolean }> =>
      ipcRenderer.invoke("fs:stat", path),
    writeBinaryFile: (path: string, data: Uint8Array): Promise<void> =>
      ipcRenderer.invoke("fs:writeBinaryFile", path, data),
    rm: (path: string): Promise<void> => ipcRenderer.invoke("fs:rm", path)
  },

  worlds: {
    list: (): Promise<Array<{ path: string; name: string; folder: string }>> =>
      ipcRenderer.invoke("worlds:list")
  },

  dialog: {
    openFile: (filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null> =>
      ipcRenderer.invoke("dialog:openFile", filters),
    openDirectory: (): Promise<string | null> => ipcRenderer.invoke("dialog:openDirectory"),
    saveFile: (defaultPath?: string, filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null> =>
      ipcRenderer.invoke("dialog:saveFile", defaultPath, filters)
  },

  file: {
    consumeOpenRequest: (): Promise<string | null> => ipcRenderer.invoke("file:consumeOpenRequest"),
    onOpenRequest(handler: (path: string) => void): () => void {
      const listener = (_event: Electron.IpcRendererEvent, path: string | null) => {
        if (path) handler(path);
      };
      ipcRenderer.on("file:openRequested", listener);
      return () => ipcRenderer.removeListener("file:openRequested", listener);
    }
  },

  menu: {
    on: (channel: string, handler: () => void): (() => void) => {
      const listener = () => handler();
      ipcRenderer.on(channel, listener);
      return () => ipcRenderer.removeListener(channel, listener);
    }
  },

  discord: {
    setActivity: (activity: {
      state?: string;
      details?: string;
      startTimestamp?: number;
      largeImageKey?: string;
      largeImageText?: string;
      smallImageKey?: string;
      smallImageText?: string;
    }): Promise<void> => ipcRenderer.invoke("discord:setActivity", activity),
    setIdle: (): Promise<void> => ipcRenderer.invoke("discord:setIdle")
  },

  mcp: {
    getStatus: () => ipcRenderer.invoke("mcp:getStatus"),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke("mcp:setEnabled", enabled),
    setPort: (port: number) => ipcRenderer.invoke("mcp:setPort", port),
    regenerateToken: () => ipcRenderer.invoke("mcp:regenerateToken"),
    onStatusChanged: (handler: (status: unknown) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, status: unknown) => handler(status);
      ipcRenderer.on("mcp:statusChanged", listener);
      return () => ipcRenderer.removeListener("mcp:statusChanged", listener);
    },
    onRpcRequest: (handler: (request: unknown) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, request: unknown) => handler(request);
      ipcRenderer.on("mcp:rpcRequest", listener);
      return () => ipcRenderer.removeListener("mcp:rpcRequest", listener);
    },
    sendRpcResponse: (response: unknown): void => {
      ipcRenderer.send("mcp:rpcResponse", response);
    }
  }
};

contextBridge.exposeInMainWorld("jsonforge", bridge);
