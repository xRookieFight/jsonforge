export interface McpServerStatus {
  available: boolean;
  enabled: boolean;
  running: boolean;
  host: string;
  port: number;
  url: string;
  token: string;
  error: string | null;
}

export interface McpRpcRequest {
  requestId: string;
  method: "tools/list" | "tools/call";
  params?: Record<string, unknown>;
}

export interface McpRpcError {
  code: number;
  message: string;
}

export interface McpRpcResponse {
  requestId: string;
  result?: unknown;
  error?: McpRpcError;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export type McpToolContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

export interface McpCaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface McpCallResult {
  content: McpToolContent[];
  isError?: boolean;
  /** Internal hint for the Electron main process to capture the canvas region. */
  _captureRect?: McpCaptureRect;
}
