import { Service, ServicePriority } from "../base/Service";
import { Container } from "../di/Container";
import { FileFilter, FileHandle } from "../../platform/PlatformBridge";
import { JfProjectFormat } from "../io/JfProjectFormat";
import { JsonUiExporter } from "../io/JsonUiExporter";
import { JsonUiImporter } from "../io/JsonUiImporter";
import { ProjectSerializer } from "../io/ProjectSerializer";
import { FileService } from "./FileService";
import { PlatformService } from "./PlatformService";
import { ProjectService } from "./ProjectService";
import { nanoid } from "nanoid";

const BUNDLE_FILTER: FileFilter = { name: "JsonForge Project", extensions: [JfProjectFormat.EXTENSION] };
const OUTLINE_FILTER: FileFilter = { name: "JsonForge Outline", extensions: ["jfproj", "json"] };
const JSON_FILTER: FileFilter = { name: "JSON UI", extensions: ["json"] };

/**
 * Open, save, import and export of the current project.
 *
 * Remembers the file a project came from, so Save writes back to it. Methods
 * resolve to false when the user cancels and throw when a file cannot be read.
 */
export class ProjectFileService extends Service {
  public static readonly NAME = "ProjectFileService";

  /** Asked before unsaved work is dropped. The UI may replace it with a dialog. */
  public confirmDiscard: () => Promise<boolean> = async () =>
    window.confirm("This project has changes that are not saved to a file. Continue anyway?");

  private handle: FileHandle | null = null;

  public getName(): string {
    return ProjectFileService.NAME;
  }

  public getPriority(): ServicePriority {
    return ServicePriority.EXPORT;
  }

  public async onEnable(): Promise<void> {
    await super.onEnable();
    this.project().bus.on("project:reset", () => {
      this.handle = null;
    });
  }

  /** Name of the file on disk, or null for a project that was never saved. */
  public fileName(): string | null {
    return this.handle?.name ?? null;
  }

  public async open(): Promise<boolean> {
    if (!(await this.mayDiscard())) return false;
    const result = await this.files().openFile([BUNDLE_FILTER, OUTLINE_FILTER]);
    if (!result) return false;
    await this.load(result.content, result.handle);
    return true;
  }

  /** Opens a file by path, for double clicked `.jfproject` files on desktop. */
  public async openPath(path: string): Promise<boolean> {
    if (!(await this.mayDiscard())) return false;
    const content = await Container.resolve<PlatformService>(PlatformService.NAME).getBridge().readPath(path);
    if (content === null) throw new Error(`Could not read ${path}`);
    await this.load(content, { kind: "file", name: path.split(/[\\/]/).pop() ?? path, path });
    return true;
  }

  public async save(): Promise<boolean> {
    if (!this.project().hasProject()) return false;
    if (!this.handle) return await this.saveAs();
    await this.files().writeTo(this.handle, await JfProjectFormat.export());
    this.project().markClean();
    return true;
  }

  public async saveAs(): Promise<boolean> {
    const project = this.project();
    if (!project.hasProject()) return false;
    const name = `${project.getMeta().name}.${JfProjectFormat.EXTENSION}`;
    const handle = await this.files().saveFile(await JfProjectFormat.export(), name, [BUNDLE_FILTER]);
    if (!handle) return false;
    this.handle = handle;
    project.markClean();
    return true;
  }

  /** Imports JSON UI as a new project, replacing the open one. */
  public async importJsonUi(): Promise<boolean> {
    if (!(await this.mayDiscard())) return false;
    const result = await this.files().openFile([JSON_FILTER]);
    if (!result) return false;
    const { namespace, root, bindings } = new JsonUiImporter().import(result.content);
    const now = Date.now();
    this.project().load({
      meta: { id: nanoid(12), name: root.name, namespace, rootId: root.id, createdAt: now, updatedAt: now },
      root: root.toData(),
      bindings
    });
    return true;
  }

  public async exportJsonUi(): Promise<boolean> {
    const project = this.project();
    if (!project.hasProject()) return false;
    const { text } = new JsonUiExporter().export(project.getMeta().namespace, project.getRoot());
    return (await this.files().saveFile(text, project.getRoot().name + ".json", [JSON_FILTER])) !== null;
  }

  public async closeProject(): Promise<boolean> {
    if (!(await this.mayDiscard())) return false;
    this.project().close();
    return true;
  }

  public async mayDiscard(): Promise<boolean> {
    return !this.project().isDirty() || (await this.confirmDiscard());
  }

  private async load(content: string, handle: FileHandle): Promise<void> {
    const parsed = JSON.parse(content) as { format?: string };
    if (parsed.format === "jfproject") {
      await JfProjectFormat.import(content);
      this.handle = handle;
      return;
    }
    // An outline has no textures in it, so Save must not overwrite it with a bundle.
    this.project().load(ProjectSerializer.fromJson(content));
  }

  private project(): ProjectService {
    return Container.resolve<ProjectService>(ProjectService.NAME);
  }

  private files(): FileService {
    return Container.resolve<FileService>(FileService.NAME);
  }
}
