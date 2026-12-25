import { z } from "zod";
import { createMcpTools, RegisteredMcpTool } from "./tools";
import { McpCallResult, McpRpcRequest, McpRpcResponse, McpToolDefinition } from "./types";

function schemaToJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema) as Record<string, unknown>;
  const { $schema: _ignored, ...rest } = raw;
  return rest;
}

export class McpDispatcher {
  private readonly tools = new Map<string, RegisteredMcpTool>();
  private cachedDefinitions: McpToolDefinition[] | null = null;

  public constructor(tools: RegisteredMcpTool[] = createMcpTools()) {
    for (const tool of tools) this.tools.set(tool.name, tool);
  }

  public listTools(): McpToolDefinition[] {
    if (!this.cachedDefinitions) {
      this.cachedDefinitions = [...this.tools.values()].map(tool => ({
        name: tool.name,
        description: tool.description,
        inputSchema: schemaToJsonSchema(tool.schema)
      }));
    }
    return this.cachedDefinitions;
  }

  public async callTool(name: string, rawArgs: unknown): Promise<McpCallResult> {
    const tool = this.tools.get(name);
    if (!tool) {
      return {
        isError: true,
        content: [{ type: "text", text: `Unknown tool "${name}".` }]
      };
    }

    const parsed = tool.schema.safeParse(rawArgs ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues
        .map(issue => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
      return {
        isError: true,
        content: [{ type: "text", text: `Invalid arguments for "${name}": ${details}` }]
      };
    }

    try {
      return await tool.execute(parsed.data);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: "text", text: message }]
      };
    }
  }

  public async handleRpc(request: McpRpcRequest): Promise<McpRpcResponse> {
    try {
      if (request.method === "tools/list") {
        return { requestId: request.requestId, result: { tools: this.listTools() } };
      }
      if (request.method === "tools/call") {
        const name = typeof request.params?.name === "string" ? request.params.name : "";
        const args = request.params?.arguments ?? {};
        const result = await this.callTool(name, args);
        return { requestId: request.requestId, result };
      }
      return {
        requestId: request.requestId,
        error: { code: -32601, message: `Unsupported MCP RPC method "${String(request.method)}".` }
      };
    } catch (err) {
      return {
        requestId: request.requestId,
        error: { code: -32603, message: err instanceof Error ? err.message : String(err) }
      };
    }
  }
}
