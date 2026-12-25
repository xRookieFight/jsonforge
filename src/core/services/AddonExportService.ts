import { Service, ServicePriority } from "../base/Service";
import { Container } from "../di/Container";
import { ProjectService } from "./ProjectService";
import { FileService } from "./FileService";
import { AddonPackBuilder } from "../addon/AddonPackBuilder";
import { generateScript } from "../addon/ScriptGenerator";
import { AddonBuildResult, AddonScreen, ScriptApi, toNamespace } from "../addon/AddonTypes";

export interface AddonExportSettings {
  packName: string;
  screenName: string;
  triggerItem: string;
  scriptApi: ScriptApi;
  /** Layout scaling of the exported screen. */
  scaleMode: "fit" | "absolute";
  /** Objective shown on the vanilla sidebar; empty leaves the sidebar alone. */
  sidebarObjective: string;
  /** Form screen opened by the script, or an always-on HUD overlay. */
  screenTarget: "form" | "hud" | "scoreboard";
  /** Scoreboard target: keep the objective name the game draws. */
  showObjectiveTitle: boolean;
  /** Scoreboard target: keep the name/score rows the game draws. */
  showScoreRows: boolean;
}

/** Builds and saves the pack of the current project (.mcaddon or .mcpack). */
export class AddonExportService extends Service {
  public static readonly NAME = "AddonExportService";

  private readonly builder = new AddonPackBuilder();

  public getName(): string {
    return AddonExportService.NAME;
  }

  public getPriority(): ServicePriority {
    return ServicePriority.EXPORT;
  }

  public defaults(): AddonExportSettings {
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    const name = project.hasProject() ? project.getMeta().name : "JsonForge Pack";
    return {
      packName: name,
      screenName: project.getScreens()[0]?.name ?? name,
      triggerItem: "minecraft:stick",
      scriptApi: "1.x",
      scaleMode: "fit",
      sidebarObjective: "",
      screenTarget: "form",
      showObjectiveTitle: true,
      showScoreRows: true
    };
  }

  public async build(settings: AddonExportSettings): Promise<AddonBuildResult> {
    return await this.builder.build({
      screens: this.screens(settings),
      packName: settings.packName,
      triggerItem: settings.triggerItem,
      scriptApi: settings.scriptApi,
      scaleMode: settings.scaleMode,
      sidebarObjective: settings.sidebarObjective.trim() || undefined,
      screenTarget: settings.screenTarget,
      showObjectiveTitle: settings.showObjectiveTitle,
      showScoreRows: settings.showScoreRows
    });
  }

  /** The behavior pack script as it would ship, or "" when none does. */
  public previewScript(settings: AddonExportSettings): string {
    const sidebarObjective = settings.sidebarObjective.trim() || undefined;
    if (settings.screenTarget !== "form" && !sidebarObjective) return "";
    return generateScript(this.screens(settings), { triggerItem: settings.triggerItem, sidebarObjective });
  }

  /**
   * Screens of the pack, the one the trigger item opens first. A HUD overlay or
   * a scoreboard is a single drawing, so only that first screen goes in.
   */
  private screens(settings: AddonExportSettings): AddonScreen[] {
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    if (!project.hasProject()) throw new Error("No project loaded.");

    const base = toNamespace(project.getMeta().namespace || settings.screenName);
    const drawn = project.getScreens();
    const used = new Set<string>();
    const unique = (wanted: string): string => {
      let namespace = wanted;
      for (let n = 2; used.has(namespace); n++) namespace = `${wanted}_${n}`;
      used.add(namespace);
      return namespace;
    };

    return (settings.screenTarget === "form" ? drawn : drawn.slice(0, 1)).map((screen, i) => ({
      name: i === 0 ? settings.screenName : screen.name,
      target: screen.name,
      namespace: unique(i === 0 ? base : `${base}_${toNamespace(screen.name)}`),
      root: screen.root
    }));
  }

  /** Builds the pack and asks the user where to write it. */
  public async exportToFile(settings: AddonExportSettings): Promise<AddonBuildResult> {
    const result = await this.build(settings);
    const bytes = new Uint8Array(await result.blob.arrayBuffer());
    const fileService = Container.resolve<FileService>(FileService.NAME);
    await fileService.saveBinaryFile(bytes, result.filename, [
      { name: "Minecraft Pack", extensions: [result.filename.split(".").pop() ?? "mcaddon"] }
    ]);
    return result;
  }
}
