# MCP Server

JsonForge includes a local Model Context Protocol (MCP) server in the desktop app so AI assistants can inspect and edit the open project live while you watch the canvas update. Every edit flows through the editor history stack, so you can undo or redo AI changes at any time.

The MCP server requires the JsonForge desktop app. It is unavailable in the browser build.

## Setup

1. Open the JsonForge desktop app and open or create a project.
2. Open **Edit > Settings** and scroll to the **MCP Server** section.
3. Toggle **Enable MCP Server** on. The server is off by default and remembers your toggle state, port, and bearer token across restarts.
4. By default the server listens on `http://127.0.0.1:38421/mcp`. You can pick any port between `1024` and `65535` and click **Apply**.
5. Click **Copy Config** to copy a ready to paste client configuration with your endpoint URL and bearer token.

If the chosen port is already occupied by another program, the status badge shows **Error** along with the reason. Pick a different port and click **Apply**.

## Client Configuration

JsonForge serves MCP over **Streamable HTTP** at `http://127.0.0.1:<port>/mcp` with bearer token authentication.

### Generic MCP JSON Configuration

Paste this block into your client's MCP configuration file (such as `.mcp.json` or Cursor's `mcp.json`), replacing `<PORT>` and `<TOKEN>` with the values from Settings:

```json
{
  "mcpServers": {
    "jsonforge": {
      "type": "http",
      "url": "http://127.0.0.1:38421/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN>"
      }
    }
  }
}
```

### Claude Code CLI

```bash
claude mcp add --transport http jsonforge http://127.0.0.1:38421/mcp \
  --header "Authorization: Bearer <TOKEN>"
```

## Available Tools

### Project and Screens

| Tool | Description |
| --- | --- |
| `get_project_info` | Returns project metadata, screens, active screen id, selection, dirty state, and undo/redo flags. |
| `list_screens` | Lists all screens with start flag, active flag, root id, root size, and element count. |
| `add_screen` | Creates a new blank screen and switches to it. |
| `rename_screen` | Renames a screen and updates button screen actions pointing to it. |
| `duplicate_screen` | Duplicates a screen with its full element tree and bindings. |
| `delete_screen` | Deletes a screen (fails if it is the last screen). |
| `activate_screen` | Switches the active screen shown on the canvas. |
| `set_start_screen` | Moves a screen to the start position for pack exports. |

### Inspecting Elements and Schemas

| Tool | Description |
| --- | --- |
| `get_element_tree` | Reads the element hierarchy of a screen with optional `rootId`, `maxDepth`, `includeProperties`, and `propertyKeys` filters, plus resolved layout boxes. |
| `get_element` | Reads a single element's properties, bindings, child ids, lock state, and resolved layout box. |
| `list_element_types` | Lists every registered Bedrock JSON UI element type and its full property schema. |
| `list_textures` | Lists user, vanilla, and preset textures with dimensions and nine-slice metadata. |
| `capture_canvas` | Captures a PNG screenshot of the live editor canvas board. |

### Editing Elements and Bindings

| Tool | Description |
| --- | --- |
| `add_element` | Adds a validated element under a parent (`typeId`, `parentId`, `name`, `properties`, `index`). Automatically assigns the first free `grid_position` when added into a `grid`. |
| `update_element_properties` | Validates and updates one or more properties (and optional `locked` state) in one undo step. |
| `rename_element` | Renames an element. |
| `move_element` | Moves or reorders an element under a container parent. |
| `duplicate_element` | Duplicates an element subtree and its bindings. |
| `delete_element` | Deletes an element and its subtree (cannot delete a screen root). |
| `get_bindings` | Returns all JSON UI bindings attached to an element. |
| `set_bindings` | Replaces the bindings of an element in one undo step. |
| `batch_edit` | Runs up to 100 element edits as a single undo step. Supports `ref` and `$ref:<name>` to reference newly added elements in later steps, and rolls back completely if any step fails. |

### JSON UI, Validation, and History

| Tool | Description |
| --- | --- |
| `get_screen_json_ui` | Exports a screen to Bedrock JSON UI text. |
| `replace_screen_from_json_ui` | Imports a Bedrock JSON UI document into a screen as one undo step. |
| `validate_project` | Runs the project validator across all screens and reports errors and warnings. |
| `undo` | Undoes the most recent edit. |
| `redo` | Redoes the most recently undone edit. |

## Security

* **Loopback only**: The HTTP server binds strictly to `127.0.0.1` and never listens on external network interfaces.
* **Off by default**: Nothing listens until you explicitly enable the server in Settings.
* **Bearer token authentication**: A random 256-bit token is generated locally and saved to `mcp-config.json` in the Electron user data directory with `0600` owner only permissions. Tokens are verified in constant time and are never written to logs.
* **Token rotation**: Clicking **Regenerate** replaces the token immediately and closes all open MCP sessions.
* **DNS rebinding protection**: Every request must carry a loopback `Host` header matching the bound port, and any present `Origin` header must be an HTTP loopback origin.
* **Resource limits**: Request bodies are capped at 1 MiB, concurrent sessions are capped, and renderer RPC calls time out after 15 seconds.
* **No host access**: MCP tools only operate on the open in-memory project and never expose file system or shell execution.
