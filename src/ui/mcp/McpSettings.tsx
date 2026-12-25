import { useEffect, useState } from "react";
import { McpServerStatus } from "../../core/mcp/types";
import "./mcp.css";

function buildClientConfig(url: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        jsonforge: {
          type: "http",
          url,
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      }
    },
    null,
    2
  );
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

/** Settings section for the local MCP server. */
export function McpSettings() {
  const mcpApi = typeof window !== "undefined" ? window.jsonforge?.mcp : undefined;
  const [status, setStatus] = useState<McpServerStatus | null>(null);
  const [portDraft, setPortDraft] = useState("38421");
  const [showToken, setShowToken] = useState(false);
  const [copied, setCopied] = useState<"url" | "token" | "config" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!mcpApi) return;
    let active = true;
    void mcpApi.getStatus().then(next => {
      if (!active) return;
      setStatus(next);
      setPortDraft(String(next.port));
    });
    const off = mcpApi.onStatusChanged(next => {
      setStatus(next);
      setPortDraft(String(next.port));
    });
    return () => {
      active = false;
      off();
    };
  }, [mcpApi]);

  const markCopied = (kind: "url" | "token" | "config") => {
    setCopied(kind);
    window.setTimeout(() => setCopied(prev => (prev === kind ? null : prev)), 1600);
  };

  if (!mcpApi) {
    return (
      <div className="jf-mcp">
        <div className="jf-mcp__header">
          <span className="jf-mcp__title">MCP Server</span>
          <span className="jf-mcp__badge">Desktop Only</span>
        </div>
        <p className="jf-mcp__note">
          The local MCP server lets AI clients inspect and edit your open project live. Install and open the JsonForge desktop app to enable it.
        </p>
      </div>
    );
  }

  if (!status) {
    return (
      <div className="jf-mcp">
        <div className="jf-mcp__header">
          <span className="jf-mcp__title">MCP Server</span>
          <span className="jf-mcp__badge">Loading</span>
        </div>
      </div>
    );
  }

  const handleToggle = async () => {
    setBusy(true);
    try {
      const next = await mcpApi.setEnabled(!status.enabled);
      setStatus(next);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyPort = async () => {
    const parsed = Number(portDraft);
    setBusy(true);
    try {
      const next = await mcpApi.setPort(parsed);
      setStatus(next);
      setPortDraft(String(next.port));
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerate = async () => {
    setBusy(true);
    try {
      const next = await mcpApi.regenerateToken();
      setStatus(next);
    } finally {
      setBusy(false);
    }
  };

  const maskedToken = status.token.length > 0 ? "•".repeat(Math.min(28, status.token.length)) : "";
  const previewConfig = buildClientConfig(status.url, showToken ? status.token : "<YOUR_TOKEN>");
  const realConfig = buildClientConfig(status.url, status.token);
  const badgeClass = status.error
    ? "jf-mcp__badge jf-mcp__badge--error"
    : status.running
      ? "jf-mcp__badge jf-mcp__badge--running"
      : "jf-mcp__badge";
  const badgeText = status.error ? "Error" : status.running ? "Running" : "Stopped";

  return (
    <div className="jf-mcp">
      <div className="jf-mcp__header">
        <span className="jf-mcp__title">MCP Server</span>
        <span className={badgeClass}>{badgeText}</span>
      </div>

      <p className="jf-mcp__note">
        Listens on 127.0.0.1 only so local AI clients can read and edit the open project live while you watch the canvas.
      </p>

      {status.error && <div className="jf-mcp__error">{status.error}</div>}

      <div className="jf-form__row">
        <div className="jf-mcp__row-inline">
          <label htmlFor="jf-mcp-enabled">Enable MCP Server</label>
          <label className="jf-switch">
            <input
              id="jf-mcp-enabled"
              type="checkbox"
              checked={status.enabled}
              disabled={busy}
              onChange={() => void handleToggle()}
            />
            <span className="jf-switch__slider" />
          </label>
        </div>
      </div>

      <div className="jf-form__row">
        <label htmlFor="jf-mcp-port">Port (1024 to 65535)</label>
        <div className="jf-mcp__inline">
          <input
            id="jf-mcp-port"
            className="jf-input jf-input--num"
            type="number"
            min={1024}
            max={65535}
            step={1}
            value={portDraft}
            disabled={busy}
            onChange={e => setPortDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") void handleApplyPort();
            }}
          />
          <button
            type="button"
            className="jf-btn"
            disabled={busy || Number(portDraft) === status.port}
            onClick={() => void handleApplyPort()}
          >
            Apply
          </button>
        </div>
      </div>

      <div className="jf-form__row">
        <label htmlFor="jf-mcp-url">Endpoint URL</label>
        <div className="jf-mcp__inline">
          <input
            id="jf-mcp-url"
            className="jf-input jf-mcp__mono"
            type="text"
            readOnly
            value={status.url}
          />
          <button
            type="button"
            className="jf-btn"
            onClick={async () => {
              if (await copyText(status.url)) markCopied("url");
            }}
          >
            {copied === "url" ? "Copied" : "Copy URL"}
          </button>
        </div>
      </div>

      <div className="jf-form__row">
        <label htmlFor="jf-mcp-token">Bearer Token</label>
        <div className="jf-mcp__inline">
          <input
            id="jf-mcp-token"
            className="jf-input jf-mcp__mono"
            type="text"
            readOnly
            value={showToken ? status.token : maskedToken}
          />
          <button
            type="button"
            className="jf-btn jf-btn--ghost"
            onClick={() => setShowToken(v => !v)}
          >
            {showToken ? "Hide" : "Show"}
          </button>
          <button
            type="button"
            className="jf-btn"
            onClick={async () => {
              if (await copyText(status.token)) markCopied("token");
            }}
          >
            {copied === "token" ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            className="jf-btn"
            disabled={busy}
            onClick={() => void handleRegenerate()}
          >
            Regenerate
          </button>
        </div>
      </div>

      <div className="jf-form__row">
        <div className="jf-mcp__row-inline">
          <label>Client Configuration</label>
          <button
            type="button"
            className="jf-btn"
            onClick={async () => {
              if (await copyText(realConfig)) markCopied("config");
            }}
          >
            {copied === "config" ? "Copied" : "Copy Config"}
          </button>
        </div>
        <pre className="jf-mcp__code">{previewConfig}</pre>
      </div>
    </div>
  );
}
