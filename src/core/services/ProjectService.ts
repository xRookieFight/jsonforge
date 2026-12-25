import { Service, ServicePriority } from "../base/Service";
import { Container } from "../di/Container";
import { EventBus } from "../event/EventBus";
import { ElementNode, ElementNodeData } from "../element/ElementNode";
import { BindingDescriptor, BindingService } from "./BindingService";
import { ProjectTemplates, TemplateId } from "./templates/ProjectTemplates";
import { nanoid } from "nanoid";

export interface ProjectMeta {
  id: string;
  name: string;
  namespace: string;
  rootId: string;
  createdAt: number;
  updatedAt: number;
}

/** One drawn screen. The first screen of a project is the one the pack opens. */
export interface ProjectScreen {
  id: string;
  name: string;
  root: ElementNode;
}

export interface ProjectScreenData {
  id: string;
  name: string;
  root: ElementNodeData;
}

export interface ProjectSnapshot {
  meta: ProjectMeta;
  /** The first screen again, so files stay readable for single screen versions. */
  root: ElementNodeData;
  screens?: ProjectScreenData[];
  bindings?: Record<string, BindingDescriptor[]>;
}

/**
 * Holds the open project.
 *
 * Swapping or closing a project emits "project:closing" while the old one is
 * still readable, then "project:reset" for services holding per project state.
 */
export class ProjectService extends Service {
  public static readonly NAME = "ProjectService";
  public readonly bus = new EventBus();

  private meta: ProjectMeta | null = null;
  private screens: ProjectScreen[] = [];
  private activeId: string | null = null;
  private dirty = false;

  public getName(): string {
    return ProjectService.NAME;
  }

  public getPriority(): ServicePriority {
    return ServicePriority.PROJECT;
  }

  public createNew(name: string, namespace: string, template: TemplateId = "server_form"): void {
    const { root } = ProjectTemplates.build(template);
    const meta: ProjectMeta = {
      id: nanoid(12),
      name,
      namespace,
      rootId: root.id,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    this.set(meta, root);
  }

  public set(meta: ProjectMeta, root: ElementNode): void {
    this.replace(meta, [{ id: nanoid(8), name: meta.name, root }], {});
  }

  public load(snapshot: ProjectSnapshot): void {
    const screens = snapshot.screens?.length
      ? snapshot.screens.map(s => ({ id: s.id, name: s.name, root: ElementNode.fromData(s.root) }))
      : [{ id: nanoid(8), name: snapshot.meta.name, root: ElementNode.fromData(snapshot.root) }];
    this.replace({ ...snapshot.meta }, screens, snapshot.bindings ?? {});
  }

  public getMeta(): ProjectMeta {
    if (!this.meta) throw new Error("No project loaded.");
    return this.meta;
  }

  /** Root of the screen being edited. */
  public getRoot(): ElementNode {
    const screen = this.getActiveScreen();
    if (!screen) throw new Error("No project loaded.");
    return screen.root;
  }

  public hasProject(): boolean {
    return this.meta !== null && this.screens.length > 0;
  }

  public getScreens(): readonly ProjectScreen[] {
    return this.screens;
  }

  public getActiveScreen(): ProjectScreen | null {
    return this.screens.find(s => s.id === this.activeId) ?? this.screens[0] ?? null;
  }

  public getActiveScreenId(): string | null {
    return this.getActiveScreen()?.id ?? null;
  }

  public setActiveScreen(id: string): void {
    if (id === this.activeId || !this.screens.some(s => s.id === id)) return;
    this.activeId = id;
    this.bus.emit("project:screen-changed", id);
  }

  /** Swaps the whole screen list. History belongs to the caller. */
  public setScreens(screens: ProjectScreen[], activeId?: string): void {
    if (!this.meta || screens.length === 0) return;
    this.screens = [...screens];
    this.meta.rootId = screens[0].root.id;
    const previous = this.activeId;
    const wanted = activeId ?? previous;
    this.activeId = screens.some(s => s.id === wanted) ? wanted : screens[0].id;
    if (this.activeId !== previous) this.bus.emit("project:screen-changed", this.activeId);
    this.markDirty();
  }

  /** Finds an element on any screen, not just the active one. */
  public findNode(id: string): ElementNode | null {
    for (const screen of this.screens) {
      const node = screen.root.findById(id);
      if (node) return node;
    }
    return null;
  }

  public markDirty(): void {
    if (!this.meta) return;
    this.dirty = true;
    this.meta.updatedAt = Date.now();
    this.bus.emit("project:dirty", true);
    this.bus.emit("project:tree-changed", this.getRoot());
  }

  public markClean(): void {
    this.dirty = false;
    this.bus.emit("project:dirty", false);
  }

  public isDirty(): boolean {
    return this.dirty;
  }

  public snapshot(): ProjectSnapshot {
    if (!this.meta || this.screens.length === 0) throw new Error("No project loaded.");
    const screens = this.screens.map(s => ({ id: s.id, name: s.name, root: s.root.toData() }));
    return { meta: { ...this.meta }, root: screens[0].root, screens, bindings: this.usedBindings() };
  }

  public renameProject(name: string): void {
    if (!this.meta) return;
    this.meta.name = name;
    this.markDirty();
  }

  public setNamespace(namespace: string): void {
    if (!this.meta) return;
    this.meta.namespace = namespace;
    this.markDirty();
  }

  public close(): void {
    if (this.hasProject()) this.bus.emit("project:closing", null);
    this.meta = null;
    this.screens = [];
    this.activeId = null;
    this.dirty = false;
    this.bus.emit("project:reset", null);
    this.bus.emit("project:closed", null);
  }

  private replace(meta: ProjectMeta, screens: ProjectScreen[], bindings: Record<string, BindingDescriptor[]>): void {
    if (this.hasProject()) this.bus.emit("project:closing", null);
    this.meta = meta;
    this.screens = screens;
    this.activeId = screens[0].id;
    this.dirty = false;
    this.bus.emit("project:reset", null);

    const service = Container.resolve<BindingService>(BindingService.NAME);
    for (const [elementId, list] of Object.entries(bindings)) service.set(elementId, list);
    this.bus.emit("project:changed", { meta, root: screens[0].root });
  }

  /** Deleted elements keep their bindings around for undo, but not in a file. */
  private usedBindings(): Record<string, BindingDescriptor[]> {
    const out: Record<string, BindingDescriptor[]> = {};
    for (const [id, list] of Container.resolve<BindingService>(BindingService.NAME).all()) {
      if (this.findNode(id)) out[id] = list.map(b => ({ ...b }));
    }
    return out;
  }
}
