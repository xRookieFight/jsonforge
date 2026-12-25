import { useEffect, useState } from "react";
import { Box, FileInput, FileText, FolderOpen, Info, Plus, Settings } from "lucide-react";
import { version } from "../../../package.json";
import { ProjectFileService } from "../../core/services/ProjectFileService";
import { Landscape, TemplatePreview } from "./Artwork";
import { Container } from "../../core/di/Container";
import { ProjectService } from "../../core/services/ProjectService";
import { PersistenceService } from "../../core/services/PersistenceService";
import { PresetService } from "../../core/services/PresetService";
import { ElementNode } from "../../core/element/ElementNode";
import { nanoid } from "nanoid";

interface Props {
  onEnter(): void;
  onNew(): void;
  onSettings(): void;
  onAbout(): void;
  onError(reason: unknown): void;
}

interface RecentEntry {
  id: string;
  name: string;
  updatedAt: number;
}

interface Template {
  id: string;
  title: string;
  description: string;
  factory(): { name: string; namespace: string; root: ElementNode };
}

const TEMPLATES: Template[] = [
  {
    id: "blank",
    title: "Blank Form",
    description: "Empty 384×216 screen in JSON UI units. Build from scratch.",
    factory: () => ({
      name: "blank_form",
      namespace: "custom_namespace",
      root: new ElementNode("panel", "root", {
        size: [384, 216],
        anchor_from: "center",
        anchor_to: "center"
      })
    })
  },
  {
    id: "dialog",
    title: "Dialog Form",
    description: "Centered dialog panel with title label and nine-slice background.",
    factory: () => {
      const root = new ElementNode("panel", "root", {
        size: [384, 216],
        anchor_from: "center",
        anchor_to: "center"
      });
      const preset = Container.resolve<PresetService>(PresetService.NAME).get("preset:dialog");
      if (preset) root.addChild(preset.factory());
      return { name: "dialog_form", namespace: "custom_namespace", root };
    }
  },
  {
    id: "list",
    title: "Form Buttons List",
    description: "Scrolling stack panel with a collection of form buttons.",
    factory: () => {
      const root = new ElementNode("panel", "root", {
        size: [384, 216],
        anchor_from: "center",
        anchor_to: "center"
      });
      const preset = Container.resolve<PresetService>(PresetService.NAME).get("preset:form-list");
      if (preset) root.addChild(preset.factory());
      return { name: "form_list", namespace: "custom_namespace", root };
    }
  },
  {
    id: "scoreboard",
    title: "Scoreboard Sidebar",
    description:
      "Top-right sidebar HUD, with an objective created by the script.",
    factory: () => {
      const root = new ElementNode("panel", "root", {
        size: [384, 216],
        anchor_from: "center",
        anchor_to: "center"
      });

      const sidebar = new ElementNode("panel", "sidebar", {
        size: [96, 74],
        offset: [-4, 30],
        anchor_from: "top_right",
        anchor_to: "top_right"
      });

      sidebar.addChild(
        new ElementNode("label", "sidebar_title", {
          size: [96, 12],
          offset: [0, 2],
          anchor_from: "top_middle",
          anchor_to: "top_middle",
          text: "MY SERVER",
          color: "#ffd166",
          text_alignment: "center",
          font_size: "large",
          shadow: true
        })
      );

      const lines = ["Rank: Member", "Coins: 0", "Kills: 0", "Wins: 0"];
      lines.forEach((text, index) => {
        sidebar.addChild(
          new ElementNode("label", `sidebar_line_${index + 1}`, {
            size: [90, 10],
            offset: [4, 18 + index * 12],
            anchor_from: "top_left",
            anchor_to: "top_left",
            text,
            color: "#ffffff",
            text_alignment: "left",
            shadow: true
          })
        );
      });

      root.addChild(sidebar);
      return { name: "scoreboard_sidebar", namespace: "custom_namespace", root };
    }
  },
  {
    id: "stats-menu",
    title: "Stats Menu",
    description: "Centered form with buttons that read and change a scoreboard objective when clicked.",
    factory: () => {
      const root = new ElementNode("panel", "root", {
        size: [384, 216],
        anchor_from: "center",
        anchor_to: "center"
      });
      const panel = new ElementNode("panel", "score_panel", {
        size: [200, 140],
        anchor_from: "center",
        anchor_to: "center"
      });
      panel.addChild(
        new ElementNode("label", "score_title", {
          size: [180, 14],
          offset: [0, 8],
          anchor_from: "top_middle",
          anchor_to: "top_middle",
          text: "Stats",
          color: "#ffffff",
          text_alignment: "center",
          font_size: "large",
          shadow: true
        })
      );

      // The score placeholder is filled in by the generated script every time
      // the form opens, so the button doubles as a live readout.
      const buttons: Array<{ name: string; text: string; props: Record<string, unknown> }> = [
        { name: "coins_readout", text: "Coins: {score:coins}", props: { action_type: "none" } },
        {
          name: "earn_button",
          text: "Earn 5 coins",
          props: {
            action_type: "scoreboard",
            scoreboard_objective: "coins",
            scoreboard_operation: "add",
            scoreboard_amount: 5
          }
        },
        {
          name: "spend_button",
          text: "Spend 5 coins",
          props: {
            action_type: "scoreboard",
            scoreboard_objective: "coins",
            scoreboard_operation: "remove",
            scoreboard_amount: 5
          }
        },
        {
          name: "reset_button",
          text: "Reset",
          props: { action_type: "scoreboard", scoreboard_objective: "coins", scoreboard_operation: "reset" }
        }
      ];

      buttons.forEach((button, index) => {
        panel.addChild(
          new ElementNode("button", button.name, {
            size: [170, 22],
            offset: [0, 30 + index * 26],
            anchor_from: "top_middle",
            anchor_to: "top_middle",
            text: button.text,
            text_alignment: "center",
            ...button.props
          })
        );
      });

      root.addChild(panel);
      return { name: "stats_menu", namespace: "custom_namespace", root };
    }
  },
  {
    id: "hud",
    title: "HUD Overlay",
    description: "Top-left stat panel + bottom hotbar slots. Good starting HUD modification.",
    factory: () => {
      const root = new ElementNode("panel", "root", {
        size: [384, 216],
        anchor_from: "center",
        anchor_to: "center"
      });
      const stats = new ElementNode("stack_panel", "stat_stack", {
        size: [110, 40],
        offset: [6, 6],
        anchor_from: "top_left",
        anchor_to: "top_left",
        orientation: "vertical"
      });
      stats.addChild(
        new ElementNode("label", "health_label", {
          size: [110, 10],
          text: "HP 20 / 20",
          color: "#ff5d5d",
          font_size: "large"
        })
      );
      stats.addChild(
        new ElementNode("label", "hunger_label", {
          size: [110, 10],
          text: "Hunger 20",
          color: "#f7c45c",
          font_size: "large"
        })
      );
      const hotbar = new ElementNode("stack_panel", "hotbar", {
        size: [182, 22],
        offset: [0, -6],
        anchor_from: "bottom_middle",
        anchor_to: "bottom_middle",
        orientation: "horizontal"
      });
      for (let i = 0; i < 9; i++) {
        hotbar.addChild(
          new ElementNode("image", `slot_${i}`, {
            size: [20, 20],
            texture: "textures/ui/hotbar_slot"
          })
        );
      }
      root.addChild(stats);
      root.addChild(hotbar);
      return { name: "hud_overlay", namespace: "custom_namespace", root };
    }
  }
];

export function WelcomeScreen({ onEnter, onNew, onSettings, onAbout, onError }: Props) {
  const [recents, setRecents] = useState<RecentEntry[]>([]);
  const files = Container.resolve<ProjectFileService>(ProjectFileService.NAME);

  useEffect(() => {
    const load = async () => {
      const persistence = Container.resolve<PersistenceService>(PersistenceService.NAME);
      const all = await persistence.listProjects();
      const sorted = all
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 8)
        .map(p => ({ id: p.id, name: p.name, updatedAt: p.updatedAt }));
      setRecents(sorted);
    };
    void load().catch(onError);
  }, []);

  const useTemplate = (template: Template) => {
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    const { name: n, namespace: ns, root } = template.factory();
    project.set(
      {
        id: nanoid(12),
        name: n,
        namespace: ns,
        rootId: root.id,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      root
    );
    onEnter();
  };

  const openRecent = async (id: string) => {
    const persistence = Container.resolve<PersistenceService>(PersistenceService.NAME);
    const row = await persistence.getProject(id);
    if (!row) throw new Error("This recent project is no longer available.");
    const snapshot = row.data as { meta: { id: string; name: string; namespace: string; rootId: string; createdAt: number; updatedAt: number }; root: ReturnType<ElementNode["toData"]> };
    Container.resolve<ProjectService>(ProjectService.NAME).load(snapshot);
    onEnter();
  };

  return (
    <main className="home">
      <header>
        <Box size={23} /><strong>JsonForge</strong><code>v{version}</code>
        <button onClick={onAbout}><Info size={16} />About</button>
        <button onClick={onSettings}><Settings size={16} />Settings</button>
      </header>
      <div className="home-inner">
        <section className="landscape">
          <Landscape />
          <div>
            <small>Minecraft Bedrock Edition</small>
            <h1>JSON UI Studio</h1>
            <div className="start-actions">
              <button className="jf-btn jf-btn--primary" onClick={onNew}><Plus size={17} />New project<kbd>Ctrl N</kbd></button>
              <button className="jf-btn" onClick={() => files.open().catch(onError)}><FolderOpen size={16} />Open project<kbd>Ctrl O</kbd></button>
              <button className="jf-btn" onClick={() => files.importJsonUi().catch(onError)}><FileInput size={16} />Import JSON UI</button>
            </div>
          </div>
        </section>
        <div className="home-columns">
          <section>
            <h2>Start from a template</h2>
            <div className="templates">
              {TEMPLATES.map(t => (
                <button key={t.id} title={t.description} onClick={() => useTemplate(t)}>
                  <TemplatePreview id={t.id} />
                  <strong>{t.title}</strong>
                </button>
              ))}
            </div>
          </section>
          <section>
            <h2>Recent projects</h2>
            {!recents.length && <p>Projects you edit on this device will appear here.</p>}
            {recents.map(entry => (
              <button className="recent" key={entry.id} onClick={() => openRecent(entry.id).catch(onError)}>
                <FileText size={16} /><strong>{entry.name}</strong><time>{formatDate(entry.updatedAt)}</time>
              </button>
            ))}
          </section>
        </div>
      </div>
    </main>
  );
}

function formatDate(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}
