import { useEffect, useRef, useState } from "react";
import { CodeXml, Columns2, Copy, Ellipsis, House, LayoutGrid, PanelsTopLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { useProjectStore } from "../../state/projectStore";
import { ModalShell } from "../modals/ModalShell";
import { DockNode } from "./DockLayout";

export const modes = {
  Design: PanelsTopLeft,
  Split: Columns2,
  Code: CodeXml,
  Panels: LayoutGrid
};

export type Mode = keyof typeof modes;

export function layoutFor(mode: Mode): DockNode {
  if (mode === "Panels") {
    return {
      direction: "row",
      first: {
        direction: "column",
        first: "hierarchy",
        second: { direction: "column", first: "toolbox", second: "textures", splitPercentage: 52 },
        splitPercentage: 40
      },
      second: {
        direction: "row",
        first: { direction: "column", first: "canvas", second: "json", splitPercentage: 60 },
        second: { direction: "column", first: "properties", second: "bindings", splitPercentage: 64 },
        splitPercentage: 68
      },
      splitPercentage: 21
    };
  }
  if (mode === "Code") return "json";
  if (mode === "Split") return { direction: "row", first: "canvas", second: "json", splitPercentage: 51 };
  return {
    direction: "row",
    first: { direction: "column", first: "hierarchy", second: "toolbox", splitPercentage: 55 },
    second: { direction: "row", first: "canvas", second: "properties", splitPercentage: 68 },
    splitPercentage: 21
  };
}

export function Workspace({ mode, change }: { mode: Mode; change(mode: Mode): void }) {
  const { screens, activeScreenId, setActiveScreen, addScreen, duplicateScreen, renameScreen, deleteScreen, setStartScreen } = useProjectStore();
  const current = screens.find(s => s.id === activeScreenId);
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabs.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeScreenId]);
  const [dialog, setDialog] = useState<"Rename" | "Delete" | null>(null);
  const [name, setName] = useState("");
  const close = () => setDialog(null);

  return (
    <div className="workspace">
      <div className="screens" ref={tabs}>
        {screens.map(s => (
          <button key={s.id} aria-pressed={s.id === activeScreenId} onClick={() => setActiveScreen(s.id)}>
            {s.isStart && <House size={13} aria-label="Start screen" />}{s.name}
          </button>
        ))}
      </div>
      <button title="Add screen" onClick={() => addScreen()}><Plus size={16} /></button>
      {current && <>
        <details className="screen-actions" onKeyDown={e => { if (e.key === "Escape") e.currentTarget.open = false; }} onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
        }}>
          <summary title="Screen actions"><Ellipsis size={16} /></summary>
          <div className="jf-menubar__dropdown" onClick={e => e.currentTarget.closest("details")?.removeAttribute("open")}>
            <button onClick={() => { setName(current.name); setDialog("Rename"); }}><Pencil size={14} />Rename</button>
            <button onClick={() => duplicateScreen(current.id)}><Copy size={14} />Duplicate</button>
            <button disabled={current.isStart} onClick={() => setStartScreen(current.id)}><House size={14} />Set as start</button>
            <button disabled={screens.length < 2} onClick={() => setDialog("Delete")}><Trash2 size={14} />Delete</button>
          </div>
        </details>
        <ModalShell open={!!dialog} title={dialog + " screen"} onClose={close} width={370}>
          <form className="jf-form" onSubmit={e => {
            e.preventDefault();
            if (dialog === "Delete") deleteScreen(current.id);
            else renameScreen(current.id, name.trim());
            close();
          }}>
            {dialog === "Delete" ? <span>Delete {current.name} and all its elements?</span> :
              <input autoFocus aria-label="Screen name" className="jf-input" value={name} onChange={e => setName(e.target.value)} />}
            <div className="jf-form__actions">
              <button type="button" className="jf-btn" onClick={close}>Cancel</button>
              <button className={"jf-btn " + (dialog === "Delete" ? "jf-btn--danger" : "jf-btn--primary")} disabled={dialog === "Rename" && !name.trim()}>{dialog}</button>
            </div>
          </form>
        </ModalShell>
      </>}
      <nav>{(Object.keys(modes) as Mode[]).map(key => {
        const Icon = modes[key];
        return <button key={key} aria-pressed={key === mode} onClick={() => change(key)}><Icon size={14} />{key}</button>;
      })}</nav>
    </div>
  );
}
