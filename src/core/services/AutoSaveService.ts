import { Service, ServicePriority } from "../base/Service";
import { Container } from "../di/Container";
import { ProjectService } from "./ProjectService";
import { PersistenceService } from "./PersistenceService";

export class AutoSaveService extends Service {
  public static readonly NAME = "AutoSaveService";

  private unsubscribes: Array<() => void> = [];
  private pending: ReturnType<typeof setTimeout> | null = null;

  public getName(): string {
    return AutoSaveService.NAME;
  }

  public getPriority(): ServicePriority {
    return ServicePriority.EXPORT;
  }

  public async onEnable(): Promise<void> {
    await super.onEnable();
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    const flushPending = () => {
      if (this.pending) void this.flush();
    };
    window.addEventListener("pagehide", flushPending);
    this.unsubscribes = [
      project.bus.on<boolean>("project:dirty", dirty => {
        if (dirty) this.schedule();
      }),
      project.bus.on("project:closing", flushPending),
      () => window.removeEventListener("pagehide", flushPending)
    ];
  }

  public async onDisable(): Promise<void> {
    await super.onDisable();
    for (const off of this.unsubscribes) off();
    this.unsubscribes = [];
    this.cancel();
  }

  private schedule(): void {
    this.cancel();
    this.pending = setTimeout(() => void this.flush(), 800);
  }

  private cancel(): void {
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
  }

  private async flush(): Promise<void> {
    this.cancel();
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    if (!project.hasProject()) return;
    const persistence = Container.resolve<PersistenceService>(PersistenceService.NAME);
    // Taken before the first await: on "project:closing" the project is gone right after.
    const snapshot = project.snapshot();
    try {
      await persistence.putProject(snapshot.meta.id, snapshot.meta.name, snapshot);
    } catch (err) {
      console.error("Autosave failed:", err);
    }
  }
}
