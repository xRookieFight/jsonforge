import { useEffect, useState } from "react";

import { MenuBar } from "./ui/layout/MenuBar";
import { StatusBar } from "./ui/layout/StatusBar";
import { DockLayout, DockNode } from "./ui/layout/DockLayout";
import { ToolboxPanel } from "./ui/panels/ToolboxPanel";
import { HierarchyPanel } from "./ui/panels/HierarchyPanel";
import { CanvasPanel } from "./ui/panels/CanvasPanel";
import { PropertiesPanel } from "./ui/panels/PropertiesPanel";
import { TexturesPanel } from "./ui/panels/TexturesPanel";
import { BindingsPanel } from "./ui/panels/BindingsPanel";
import { CodePanel } from "./ui/code/CodePanel";
import { layoutFor, Mode, Workspace } from "./ui/layout/Workspace";
import { ModalShell } from "./ui/modals/ModalShell";
import { ProjectFileService } from "./core/services/ProjectFileService";
import { Braces, Image, SlidersHorizontal, Shapes } from "lucide-react";
import { NewProjectModal } from "./ui/modals/NewProjectModal";
import { SettingsModal } from "./ui/modals/SettingsModal";
import { AboutModal } from "./ui/modals/AboutModal";
import { ExportAddonModal } from "./ui/modals/ExportAddonModal";
import { WelcomeScreen } from "./ui/welcome/WelcomeScreen";
import { useServiceSync } from "./hooks/useServices";
import { Container } from "./core/di/Container";
import { ProjectService } from "./core/services/ProjectService";
import { HistoryService } from "./core/services/HistoryService";
import { KeyboardService } from "./core/services/KeyboardService";
import { PlatformService } from "./core/services/PlatformService";
import { ElementNode } from "./core/element/ElementNode";
import { useProjectStore } from "./state/projectStore";
import { useEditorStore } from "./state/editorStore";

function countElements(node: ElementNode): number {
  let n = 1;
  for (const child of node.children) n += countElements(child);
  return n;
}

export function App() {
  useServiceSync();

  const refresh = useProjectStore(s => s.refreshFromServices);
  const deleteSelected = useProjectStore(s => s.deleteSelected);
  const duplicateSelected = useProjectStore(s => s.duplicateSelected);
  const copySelection = useProjectStore(s => s.copySelection);
  const cutSelection = useProjectStore(s => s.cutSelection);
  const paste = useProjectStore(s => s.paste);
  const nudgeSelection = useProjectStore(s => s.nudgeSelection);

  const [showNewProject, setShowNewProject] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showExportAddon, setShowExportAddon] = useState(false);
  const [mode, setMode] = useState<Mode>("Design");
  const [layouts, setLayouts] = useState<Partial<Record<Mode, DockNode>>>({});
  const [textures, setTextures] = useState(false);
  const [bindings, setBindings] = useState(false);
  const [error, setError] = useState("");
  const [discard, setDiscard] = useState<((ok: boolean) => void) | null>(null);
  const files = Container.resolve<ProjectFileService>(ProjectFileService.NAME);
  const report = (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason));
  const newProject = () => void files.mayDiscard().then(ok => {
    if (ok) setShowNewProject(true);
  }).catch(report);
  const answer = (ok: boolean) => {
    discard?.(ok);
    setDiscard(null);
  };

  useEffect(() => {
    const previous = files.confirmDiscard;
    files.confirmDiscard = () => new Promise(resolve => setDiscard(() => resolve));
    return () => { files.confirmDiscard = previous; };
  }, [files]);
  const [hasProject, setHasProject] = useState(false);

  useEffect(() => {
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    setHasProject(project.hasProject());
    const offChanged = project.bus.on("project:changed", () => setHasProject(true));
    const offClosed = project.bus.on("project:closed", () => setHasProject(false));
    return () => {
      offChanged();
      offClosed();
    };
  }, []);

  useEffect(() => {
    if (!hasProject) return;
    const keyboard = Container.resolve<KeyboardService>(KeyboardService.NAME);
    keyboard.register({ id: "delete", combo: "delete", description: "Delete", handler: () => deleteSelected() });
    keyboard.register({ id: "backspace", combo: "backspace", description: "Delete", handler: () => deleteSelected() });
    keyboard.register({ id: "duplicate", combo: "mod+d", description: "Duplicate", handler: () => duplicateSelected() });
    keyboard.register({ id: "copy", combo: "mod+c", description: "Copy", handler: () => copySelection() });
    keyboard.register({ id: "cut", combo: "mod+x", description: "Cut", handler: () => cutSelection() });
    keyboard.register({ id: "paste", combo: "mod+v", description: "Paste", handler: () => paste() });

    // Arrow keys nudge the selection: one unit, or a whole grid step with shift.
    const arrows: Array<{ key: string; dx: number; dy: number }> = [
      { key: "arrowleft", dx: -1, dy: 0 },
      { key: "arrowright", dx: 1, dy: 0 },
      { key: "arrowup", dx: 0, dy: -1 },
      { key: "arrowdown", dx: 0, dy: 1 }
    ];
    for (const arrow of arrows) {
      keyboard.register({
        id: "nudge-" + arrow.key,
        combo: arrow.key,
        description: "Nudge selection",
        handler: () => nudgeSelection(arrow.dx, arrow.dy)
      });
      keyboard.register({
        id: "nudge-shift-" + arrow.key,
        combo: "shift+" + arrow.key,
        description: "Nudge selection by grid step",
        handler: () => {
          const step = Math.max(1, useEditorStore.getState().gridSize);
          nudgeSelection(arrow.dx * step, arrow.dy * step);
        }
      });
    }

    return () => {
      ["delete", "backspace", "duplicate", "copy", "cut", "paste"].forEach(id => keyboard.unregister(id));
      for (const arrow of arrows) {
        keyboard.unregister("nudge-" + arrow.key);
        keyboard.unregister("nudge-shift-" + arrow.key);
      }
    };
  }, [hasProject, deleteSelected, duplicateSelected, copySelection, cutSelection, paste, nudgeSelection]);

  useEffect(() => {
    const platform = Container.resolve<PlatformService>(PlatformService.NAME);
    const keyboard = Container.resolve<KeyboardService>(KeyboardService.NAME);
    const history = Container.resolve<HistoryService>(HistoryService.NAME);
    const commands = [
      ["newProject", "mod+n", newProject],
      ["openProject", "mod+o", () => files.open().catch(report)],
      ["save", "mod+s", () => files.save().catch(report)],
      ["saveAs", "mod+shift+s", () => files.saveAs().catch(report)],
      ["settings", "mod+,", () => setShowSettings(true)],
      ["undo", "mod+z", () => history.undo()],
      ["redo", "mod+shift+z", () => history.redo()],
      ["about", "", () => setShowAbout(true)],
      ["importJsonUi", "", () => files.importJsonUi().catch(report)],
      ["exportJsonUi", "", () => files.exportJsonUi().catch(report)]
    ] as const;
    const offs = commands.map(([id, combo, action]) => {
      const handler = () => {
        // The native menu fires while typing too, where undo belongs to the text.
        const typing = document.activeElement?.closest("input, textarea, [contenteditable=true], .monaco-editor");
        if (typing && (id === "undo" || id === "redo")) document.execCommand(id);
        else if (!document.querySelector(".jf-modal__backdrop")) action();
      };
      if (platform.isElectron()) return platform.getBridge().onMenu(`menu:${id}`, handler);
      if (combo) keyboard.register({ id, combo, description: id, handler });
      return () => keyboard.unregister(id);
    });
    const onFieldKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || platform.isElectron() || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as HTMLElement;
      if (!target.matches("input, textarea, [contenteditable=true]")) return;
      const combo = "mod+" + (event.shiftKey ? "shift+" : "") + event.key.toLowerCase();
      const command = commands.find(([id, binding]) => id !== "undo" && id !== "redo" && binding === combo);
      if (command && !document.querySelector(".jf-modal__backdrop")) {
        event.preventDefault();
        command[2]();
      }
    };
    window.addEventListener("keydown", onFieldKey);
    return () => {
      window.removeEventListener("keydown", onFieldKey);
      offs.forEach(off => off());
    };
  }, []);

  useEffect(() => {
    const api = window.jsonforge;
    if (!api?.discord) return;
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    let lastSig = "";
    let dirtyTimer: ReturnType<typeof setTimeout> | null = null;
    const sendActivity = () => {
      if (!project.hasProject()) {
        return;
      }
      const meta = project.getMeta();
      const root = project.getRoot();
      const count = countElements(root);
      const sig = `act|${meta.id}|${meta.name}|${meta.namespace}|${count}`;
      if (sig === lastSig) return;
      lastSig = sig;
      const payload = {
        details: `Editing ${meta.name}`,
        state: `${count} element${count === 1 ? "" : "s"} · ${meta.namespace}`,
        startTimestamp: meta.createdAt
      };
      void api.discord.setActivity(payload);
    };
    const sendIdle = () => {
      const sig = "idle";
      if (sig === lastSig) return;
      lastSig = sig;
      void api.discord.setIdle();
    };
    let retry: ReturnType<typeof setTimeout> | null = null;
    const forceResend = () => {
      lastSig = "";
      if (project.hasProject()) sendActivity();
      else sendIdle();
    };
    if (project.hasProject()) sendActivity();
    else sendIdle();
    retry = setTimeout(forceResend, 3000);
    const offChanged = project.bus.on("project:changed", () => {
      if (retry) { clearTimeout(retry); retry = null; }
      sendActivity();
      retry = setTimeout(forceResend, 3000);
    });
    const offClosed = project.bus.on("project:closed", () => {
      if (retry) { clearTimeout(retry); retry = null; }
      sendIdle();
    });
    const offDirty = project.bus.on("project:tree-changed", () => {
      if (dirtyTimer) clearTimeout(dirtyTimer);
      dirtyTimer = setTimeout(sendActivity, 1000);
    });
    return () => {
      if (dirtyTimer) clearTimeout(dirtyTimer);
      if (retry) clearTimeout(retry);
      offChanged();
      offDirty();
      offClosed();
    };
  }, []);

  useEffect(() => {
    const api = window.jsonforge;
    if (!api) return;
    const handleOpen = (path: string) => files.openPath(path).catch(report);
    api.file.consumeOpenRequest().then(path => {
      if (path) void handleOpen(path);
    }).catch(report);
    const off = api.file.onOpenRequest(path => void handleOpen(path));
    return () => off();
  }, [files]);

  const panels = {
    hierarchy: { title: "Layers", content: <HierarchyPanel /> },
    textures: { title: "Textures", content: <TexturesPanel /> },
    bindings: { title: "Bindings", content: <BindingsPanel /> },
    toolbox: mode === "Panels" ? { title: "Elements", content: <ToolboxPanel /> } : { title: "Library", content: <>
      <div className="panel-tabs">
        <button aria-pressed={!textures} onClick={() => setTextures(false)}><Shapes size={14} />Elements</button>
        <button aria-pressed={textures} onClick={() => setTextures(true)}><Image size={14} />Textures</button>
      </div>
      {textures ? <TexturesPanel /> : <ToolboxPanel />}
    </> },
    properties: mode === "Panels" ? { title: "Properties", content: <PropertiesPanel /> } : { title: "Inspector", content: <>
      <div className="panel-tabs">
        <button aria-pressed={!bindings} onClick={() => setBindings(false)}><SlidersHorizontal size={14} />Properties</button>
        <button aria-pressed={bindings} onClick={() => setBindings(true)}><Braces size={14} />Bindings</button>
      </div>
      {bindings ? <BindingsPanel /> : <PropertiesPanel />}
    </> },
    canvas: { title: "Canvas", content: <CanvasPanel /> },
    json: { title: "JSON UI", content: <CodePanel /> }
  };

  return (
    <div className="jf-app">
      {hasProject ? <>
        <MenuBar
          onShowSettings={() => setShowSettings(true)}
          onShowAbout={() => setShowAbout(true)}
          onShowNewProject={newProject}
          onShowExportAddon={() => setShowExportAddon(true)}
          onError={report}
        />
        <Workspace mode={mode} change={setMode} />
        <div className="jf-app__body">
          <DockLayout key={mode} panels={panels} initial={layouts[mode] ?? layoutFor(mode)}
            onChange={node => { if (node) setLayouts(old => ({ ...old, [mode]: node })); }} />
        </div>
        <StatusBar />
        <ExportAddonModal open={showExportAddon} onClose={() => setShowExportAddon(false)} />
      </> : <WelcomeScreen onEnter={refresh} onNew={newProject} onError={report}
        onSettings={() => setShowSettings(true)} onAbout={() => setShowAbout(true)} />}
      <NewProjectModal open={showNewProject} onClose={() => setShowNewProject(false)} />
      <SettingsModal open={showSettings} onClose={() => setShowSettings(false)} />
      <AboutModal open={showAbout} onClose={() => setShowAbout(false)} />
      <ModalShell title="Unsaved changes" open={!!discard} onClose={() => answer(false)} width={390}>
        <p>Discard the changes made since your last save?</p>
        <div className="jf-form__actions">
          <button className="jf-btn" onClick={() => answer(false)}>Cancel</button>
          <button className="jf-btn jf-btn--danger" onClick={() => answer(true)}>Discard changes</button>
        </div>
      </ModalShell>
      <ModalShell title="Project error" open={!!error} onClose={() => setError("")}>
        <p role="alert">{error}</p>
        <div className="jf-form__actions"><button className="jf-btn" onClick={() => setError("")}>Close</button></div>
      </ModalShell>
    </div>
  );
}
