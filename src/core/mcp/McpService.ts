import { Service, ServicePriority } from "../base/Service";
import { McpDispatcher } from "./McpDispatcher";

export class McpService extends Service {
  public static readonly NAME = "McpService";

  private readonly dispatcher = new McpDispatcher();
  private unsubscribe: (() => void) | null = null;

  public getName(): string {
    return McpService.NAME;
  }

  public getPriority(): ServicePriority {
    return ServicePriority.EXPORT;
  }

  public getDispatcher(): McpDispatcher {
    return this.dispatcher;
  }

  public async onEnable(): Promise<void> {
    await super.onEnable();
    const mcp = typeof window !== "undefined" ? window.jsonforge?.mcp : undefined;
    if (!mcp) return;
    this.unsubscribe = mcp.onRpcRequest(request => {
      void this.dispatcher.handleRpc(request).then(response => {
        mcp.sendRpcResponse(response);
      });
    });
  }

  public async onDisable(): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = null;
    await super.onDisable();
  }
}
