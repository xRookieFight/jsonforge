import { app, BrowserWindow, ipcMain, dialog, Menu, shell } from "electron";
import { fileURLToPath } from "node:url";
import { dirname, extname, join } from "node:path";
import { readFile, writeFile, mkdir, readdir, stat, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { DiscordRpcManager, DiscordActivityState } from "./DiscordRpcManager";
import { AutoUpdaterManager } from "./AutoUpdaterManager";
import { McpManager } from "./mcp/McpManager";

const __dirname = dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;

class PendingOpenQueue {
  private path: string | null = null;
  private listeners = new Set<(path: string) => void>();

  public enqueue(path: string): void {
    this.path = path;
    for (const listener of this.listeners) listener(path);
  }

  public consume(): string | null {
    const next = this.path;
    this.path = null;
    return next;
  }

  public subscribe(listener: (path: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

class WindowManager {
  private window: BrowserWindow | null = null;
  private readonly pending: PendingOpenQueue;

  public constructor(pending: PendingOpenQueue) {
    this.pending = pending;
  }

  public create(): BrowserWindow {
    this.window = new BrowserWindow({
      width: 1600,
      height: 1000,
      minWidth: 1024,
      minHeight: 700,
      backgroundColor: "#1b1b1f",
      autoHideMenuBar: true,
      title: "JsonForge",
      icon: this.iconPath(),
      webPreferences: {
        preload: join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });

    if (isDev && process.env.VITE_DEV_SERVER_URL) {
      this.window.loadURL(process.env.VITE_DEV_SERVER_URL);
      this.window.webContents.openDevTools({ mode: "detach" });
    } else {
      this.window.loadFile(join(__dirname, "..", "dist", "index.html"));
    }

    this.window.webContents.setWindowOpenHandler(({ url }) => {
      shell.openExternal(url);
      return { action: "deny" };
    });

    this.window.on("closed", () => {
      this.window = null;
    });

    return this.window;
  }

  public get(): BrowserWindow | null {
    return this.window;
  }

  public focus(): void {
    if (!this.window) return;
    if (this.window.isMinimized()) this.window.restore();
    this.window.focus();
  }

  private iconPath(): string | undefined {
    if (process.platform === "win32") return join(process.resourcesPath ?? __dirname, "icons", "icon.ico");
    if (process.platform === "darwin") return join(process.resourcesPath ?? __dirname, "icons", "icon.icns");
    return join(process.resourcesPath ?? __dirname, "icons", "icon.png");
  }
}

class FileBridge {
  public register(): void {
    ipcMain.handle("fs:readFile", async (_e, path: string, encoding?: BufferEncoding) => {
      return await readFile(path, encoding ?? "utf-8");
    });
    ipcMain.handle("fs:writeFile", async (_e, path: string, data: string) => {
      await writeFile(path, data, "utf-8");
    });
    ipcMain.handle("fs:writeBinaryFile", async (_e, path: string, data: Uint8Array) => {
      await writeFile(path, Buffer.from(data));
    });
    ipcMain.handle("fs:mkdir", async (_e, path: string) => {
      await mkdir(path, { recursive: true });
    });
    ipcMain.handle("fs:readdir", async (_e, path: string) => {
      const entries = await readdir(path, { withFileTypes: true });
      return entries.map(entry => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
        isFile: entry.isFile()
      }));
    });
    ipcMain.handle("fs:stat", async (_e, path: string) => {
      const s = await stat(path);
      return { size: s.size, mtimeMs: s.mtimeMs, isDir: s.isDirectory() };
    });
    ipcMain.handle("fs:rm", async (_e, path: string) => {
      await rm(path, { recursive: true, force: true });
    });
  }
}

/**
 * Where the Minecraft installations of this machine keep their worlds.
 *
 * Bedrock on Windows stores them under the UWP package; the Linux and macOS
 * ports both go through mcpelauncher, which mirrors the same `com.mojang` tree
 * either in its own data directory or inside the Flatpak sandbox.
 */
function worldRoots(): string[] {
  const home = homedir();
  const tail = join("games", "com.mojang", "minecraftWorlds");
  const roots: string[] = [];

  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA ?? join(home, "AppData", "Local");
    roots.push(join(local, "Packages", "Microsoft.MinecraftUWP_8wekyb3d8bbwe", "LocalState", tail));
    roots.push(join(local, "Packages", "Microsoft.MinecraftWindowsBeta_8wekyb3d8bbwe", "LocalState", tail));
  } else if (process.platform === "darwin") {
    roots.push(join(home, "Library", "Application Support", "mcpelauncher", tail));
  } else {
    roots.push(join(home, ".var", "app", "io.mrarm.mcpelauncher", "data", "mcpelauncher", tail));
    roots.push(join(home, ".local", "share", "mcpelauncher", tail));
  }

  return roots;
}

class WorldBridge {
  public register(): void {
    ipcMain.handle("worlds:list", async () => {
      const worlds: Array<{ path: string; name: string; folder: string }> = [];

      for (const root of worldRoots()) {
        let entries;
        try {
          entries = await readdir(root, { withFileTypes: true });
        } catch {
          // The launcher is simply not installed on this machine.
          continue;
        }

        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          const path = join(root, entry.name);
          let name = entry.name;
          try {
            name = (await readFile(join(path, "levelname.txt"), "utf-8")).trim() || entry.name;
          } catch {
            // A folder without a level name is still a world worth listing.
          }
          worlds.push({ path, name, folder: entry.name });
        }
      }

      return worlds.sort((a, b) => a.name.localeCompare(b.name));
    });
  }
}

class DialogBridge {
  public register(window: () => BrowserWindow | null): void {
    ipcMain.handle("dialog:openFile", async (_e, filters?: Electron.FileFilter[]) => {
      const win = window();
      if (!win) return null;
      const result = await dialog.showOpenDialog(win, {
        properties: ["openFile"],
        filters: filters ?? [{ name: "All", extensions: ["*"] }]
      });
      return result.canceled ? null : result.filePaths[0];
    });
    ipcMain.handle("dialog:openDirectory", async () => {
      const win = window();
      if (!win) return null;
      const result = await dialog.showOpenDialog(win, { properties: ["openDirectory"] });
      return result.canceled ? null : result.filePaths[0];
    });
    ipcMain.handle("dialog:saveFile", async (_e, defaultPath?: string, filters?: Electron.FileFilter[]) => {
      const win = window();
      if (!win) return null;
      const result = await dialog.showSaveDialog(win, {
        defaultPath,
        filters: filters ?? [{ name: "JSON", extensions: ["json"] }]
      });
      return result.canceled ? null : result.filePath;
    });
  }
}

class AppMenu {
  public build(window: BrowserWindow): void {
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: "File",
        submenu: [
          { label: "New Project", accelerator: "CmdOrCtrl+N", click: () => window.webContents.send("menu:newProject") },
          { label: "Open .jfproject...", accelerator: "CmdOrCtrl+O", click: () => window.webContents.send("menu:openProject") },
          { label: "Save .jfproject", accelerator: "CmdOrCtrl+S", click: () => window.webContents.send("menu:save") },
          { label: "Save As...", accelerator: "CmdOrCtrl+Shift+S", click: () => window.webContents.send("menu:saveAs") },
          { type: "separator" },
          { label: "Import JSON UI...", click: () => window.webContents.send("menu:importJsonUi") },
          { label: "Export JSON UI...", click: () => window.webContents.send("menu:exportJsonUi") },
          { type: "separator" },
          { role: "quit" }
        ]
      },
      {
        label: "Edit",
        submenu: [
          { label: "Undo", accelerator: "CmdOrCtrl+Z", click: () => window.webContents.send("menu:undo") },
          { label: "Redo", accelerator: "CmdOrCtrl+Shift+Z", click: () => window.webContents.send("menu:redo") },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "delete" },
          { type: "separator" },
          { label: "Settings", accelerator: "CmdOrCtrl+,", click: () => window.webContents.send("menu:settings") }
        ]
      },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "forceReload" },
          { role: "toggleDevTools" },
          { type: "separator" },
          { role: "togglefullscreen" }
        ]
      },
      {
        label: "Help",
        submenu: [
          { label: "About JsonForge", click: () => window.webContents.send("menu:about") }
        ]
      }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }
}

function parseProjectArg(argv: string[]): string | null {
  for (const arg of argv) {
    if (extname(arg).toLowerCase() === ".jfproject") return arg;
  }
  return null;
}

class DiscordBridge {
  public constructor(private readonly rpc: DiscordRpcManager) {}

  public register(): void {
    ipcMain.handle("discord:setActivity", (_e, activity: DiscordActivityState) => {
      this.rpc.setActivity(activity);
    });
    ipcMain.handle("discord:setIdle", () => {
      this.rpc.setIdle();
    });
  }
}

class JsonForgeApp {
  private readonly pending = new PendingOpenQueue();
  private readonly windowManager = new WindowManager(this.pending);
  private readonly fileBridge = new FileBridge();
  private readonly worldBridge = new WorldBridge();
  private readonly dialogBridge = new DialogBridge();
  private readonly appMenu = new AppMenu();
  private readonly discordRpc = new DiscordRpcManager();
  private readonly discordBridge = new DiscordBridge(this.discordRpc);
  private readonly updater = new AutoUpdaterManager();
  private readonly mcp = new McpManager(() => this.windowManager.get());
  private rendererReady = false;

  private deliverOpenRequest(path: string): void {
    const window = this.windowManager.get();
    if (window && !window.isDestroyed() && this.rendererReady) {
      window.webContents.send("file:openRequested", path);
    } else {
      this.pending.enqueue(path);
    }
  }

  private openWindow(): BrowserWindow {
    const window = this.windowManager.create();
    window.on("closed", () => {
      this.rendererReady = false;
    });
    window.webContents.on("did-start-navigation", (_e, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) this.rendererReady = false;
    });
    this.appMenu.build(window);
    return window;
  }

  public bootstrap(): void {
    const gotLock = app.requestSingleInstanceLock();
    if (!gotLock) {
      app.quit();
      return;
    }

    app.on("second-instance", (_event, argv) => {
      const path = parseProjectArg(argv);
      this.windowManager.focus();
      if (path) this.deliverOpenRequest(path);
    });

    app.on("open-file", (event, path) => {
      event.preventDefault();
      this.deliverOpenRequest(path);
    });

    app.whenReady().then(async () => {
      const fromArgv = parseProjectArg(process.argv.slice(1));
      if (fromArgv) this.pending.enqueue(fromArgv);

      this.fileBridge.register();
      this.worldBridge.register();
      this.dialogBridge.register(() => this.windowManager.get());
      this.discordBridge.register();
      ipcMain.handle("file:consumeOpenRequest", () => {
        this.rendererReady = true;
        return this.pending.consume();
      });

      this.openWindow();
      await this.mcp.init();
      void this.discordRpc.connect();
      void this.updater.start(() => this.windowManager.get());
    });

    app.on("before-quit", () => {
      void this.mcp.stop();
    });

    app.on("window-all-closed", () => {
      this.discordRpc.destroy();
      void this.mcp.stop();
      if (process.platform !== "darwin") app.quit();
    });

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        this.openWindow();
      }
    });
  }
}

new JsonForgeApp().bootstrap();
