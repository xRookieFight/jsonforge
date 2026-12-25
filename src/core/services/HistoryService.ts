import { Service, ServicePriority } from "../base/Service";
import { Container } from "../di/Container";
import { EventBus } from "../event/EventBus";
import { ProjectService } from "./ProjectService";

export interface Command {
  label: string;
  /** Commands in a row with the same key fold into one undo step, for typing. */
  mergeKey?: string;
  apply(): void;
  revert(): void;
}

interface Entry {
  command: Command;
  /** Screen the change was made on, brought back before undo and redo. */
  screenId: string | null;
  at: number;
}

const MERGE_WINDOW_MS = 1000;

export class HistoryService extends Service {
  public static readonly NAME = "HistoryService";
  public readonly bus = new EventBus();

  private readonly past: Entry[] = [];
  private readonly future: Entry[] = [];
  private limit = 200;

  public getName(): string {
    return HistoryService.NAME;
  }

  public getPriority(): ServicePriority {
    return ServicePriority.HISTORY;
  }

  public async onEnable(): Promise<void> {
    await super.onEnable();
    this.project().bus.on("project:reset", () => this.clear());
  }

  public execute(command: Command): void {
    const screenId = this.project().getActiveScreenId();
    command.apply();
    this.record(command, screenId);
  }

  public push(command: Command): void {
    this.record(command, this.project().getActiveScreenId());
  }

  public undo(): void {
    const entry = this.past.pop();
    if (!entry) return;
    this.showScreen(entry);
    entry.command.revert();
    this.future.push(entry);
    this.emit();
  }

  public redo(): void {
    const entry = this.future.pop();
    if (!entry) return;
    this.showScreen(entry);
    entry.command.apply();
    this.past.push(entry);
    this.emit();
  }

  public canUndo(): boolean {
    return this.past.length > 0;
  }

  public canRedo(): boolean {
    return this.future.length > 0;
  }

  public clear(): void {
    this.past.length = 0;
    this.future.length = 0;
    this.emit();
  }

  public history(): Command[] {
    return this.past.map(entry => entry.command);
  }

  public setLimit(limit: number): void {
    this.limit = Math.max(1, limit);
  }

  private record(command: Command, screenId: string | null): void {
    const now = Date.now();
    const last = this.past[this.past.length - 1];
    const merges =
      command.mergeKey !== undefined &&
      last?.command.mergeKey === command.mergeKey &&
      this.future.length === 0 &&
      now - last.at < MERGE_WINDOW_MS;
    if (merges) {
      const first = last.command;
      last.command = { ...command, apply: () => command.apply(), revert: () => first.revert() };
      last.at = now;
    } else {
      this.past.push({ command, screenId, at: now });
      if (this.past.length > this.limit) this.past.shift();
    }
    this.future.length = 0;
    this.emit();
  }

  private showScreen(entry: Entry): void {
    if (entry.screenId) this.project().setActiveScreen(entry.screenId);
  }

  private project(): ProjectService {
    return Container.resolve<ProjectService>(ProjectService.NAME);
  }

  private emit(): void {
    this.bus.emit("history:changed", {
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      pastSize: this.past.length,
      futureSize: this.future.length
    });
  }
}
