import { useEffect, useRef, useState } from "react";
import { Box, Package, Save, Settings } from "lucide-react";
import { useProjectStore } from "../../state/projectStore";
import { Container } from "../../core/di/Container";
import { HistoryService } from "../../core/services/HistoryService";
import { ProjectService } from "../../core/services/ProjectService";
import { FileService } from "../../core/services/FileService";
import { ProjectFileService } from "../../core/services/ProjectFileService";
import { ProjectSerializer } from "../../core/io/ProjectSerializer";

interface Props {
  onShowSettings(): void;
  onShowAbout(): void;
  onShowNewProject(): void;
  onShowExportAddon(): void;
  onError(reason: unknown): void;
}

interface MenuDef {
  label: string;
  items: Array<{ label: string; shortcut?: string; action(): void } | { separator: true }>;
}

export function MenuBar({ onShowSettings, onShowAbout, onShowNewProject, onShowExportAddon, onError }: Props) {
  const files = Container.resolve<ProjectFileService>(ProjectFileService.NAME);
  const namespace = useProjectStore(s => s.namespace);
  const dirty = useProjectStore(s => s.dirty);
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  const setNamespace = useProjectStore(s => s.setNamespace);

  const [open, setOpen] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(null);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, []);

  const file: MenuDef = {
    label: "File",
    items: [
      { label: "New Project", shortcut: "Ctrl+N", action: onShowNewProject },
      { label: "Open Project…", shortcut: "Ctrl+O", action: () => files.open().catch(onError) },
      { label: "Save", shortcut: "Ctrl+S", action: () => files.save().catch(onError) },
      { label: "Save As…", shortcut: "Ctrl+Shift+S", action: () => files.saveAs().catch(onError) },
      { label: "Save Project Outline", action: () => saveProject().catch(onError) },
      { separator: true },
      { label: "Import JSON UI…", action: () => files.importJsonUi().catch(onError) },
      { label: "Export JSON UI…", action: () => files.exportJsonUi().catch(onError) },
      { label: "Export Addon (.mcaddon)...", action: onShowExportAddon },
      { separator: true },
      { label: "Close Project", action: () => files.closeProject().catch(onError) }
    ]
  };

  const edit: MenuDef = {
    label: "Edit",
    items: [
      { label: "Undo", shortcut: "Ctrl+Z", action: () => Container.resolve<HistoryService>(HistoryService.NAME).undo() },
      { label: "Redo", shortcut: "Ctrl+Shift+Z", action: () => Container.resolve<HistoryService>(HistoryService.NAME).redo() },
      { separator: true },
      { label: "Settings", shortcut: "Ctrl+,", action: onShowSettings }
    ]
  };

  const help: MenuDef = {
    label: "Help",
    items: [{ label: "About JsonForge", action: onShowAbout }]
  };

  const menus: MenuDef[] = [file, edit, help];

  return (
    <div className="jf-menubar" ref={wrapperRef} onKeyDown={e => { if (e.key === "Escape") setOpen(null); }}>
      <div className="jf-menubar__brand">
        <Box size={16} strokeWidth={2} className="jf-menubar__logo" />
        <span className="jf-menubar__title">JsonForge</span>
      </div>
      <div className="jf-menubar__menus">
        {menus.map(menu => (
          <div key={menu.label} className="jf-menubar__menu">
            <button
              type="button"
              className={"jf-menubar__btn" + (open === menu.label ? " jf-menubar__btn--open" : "")}
              onClick={() => setOpen(open === menu.label ? null : menu.label)}
            >
              {menu.label}
            </button>
            {open === menu.label && (
              <div className="jf-menubar__dropdown">
                {menu.items.map((item, idx) =>
                  "separator" in item ? (
                    <div key={"sep-" + idx} className="jf-menubar__sep" />
                  ) : (
                    <button
                      key={item.label}
                      type="button"
                      className="jf-menubar__item"
                      onClick={() => {
                        item.action();
                        setOpen(null);
                      }}
                    >
                      <span>{item.label}</span>
                      {item.shortcut && <span className="jf-menubar__shortcut">{item.shortcut}</span>}
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="jf-menubar__right">
        <label className="jf-menubar__field">
          <span>namespace</span>
          <input
            className="jf-input jf-input--inline"
            value={namespace}
            onChange={e => setNamespace(e.target.value)}
          />
        </label>
        <span className="jf-menubar__doc">
          {files.fileName() ?? (project.hasProject() ? project.getMeta().name : "")}
          {dirty ? " •" : ""}
        </span>
        <button className="jf-icon-btn" title="Settings" onClick={onShowSettings}><Settings size={16} /></button>
        <button className="jf-icon-btn" title="Save project" onClick={() => files.save().catch(onError)}><Save size={16} /></button>
        <button className="jf-btn jf-btn--primary" onClick={onShowExportAddon}><Package size={15} />Export</button>
      </div>
    </div>
  );
}

async function saveProject(): Promise<void> {
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  if (!project.hasProject()) return;
  const fileService = Container.resolve<FileService>(FileService.NAME);
  const snapshot = project.snapshot();
  const text = ProjectSerializer.toJson(snapshot);
  await fileService.saveFile(text, project.getMeta().name + ".jfproj", [
    { name: "JsonForge Project", extensions: ["jfproj"] }
  ]);
}
