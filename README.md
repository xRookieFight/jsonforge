<div align="center">

# JsonForge

**Visual JSON UI editor for Minecraft: Bedrock Edition.**

<img src=".github/showcase.png">

<sub>Web + Electron · MIT licensed · open source</sub>

![CI](https://github.com/jfbedrock/jsonforge/actions/workflows/ci.yml/badge.svg)
![Release](https://github.com/jfbedrock/jsonforge/actions/workflows/release.yml/badge.svg)
![License](https://img.shields.io/github/license/jfbedrock/jsonforge)
![Node](https://img.shields.io/badge/node-%3E%3D22-339933)

</div>

---

## What it is

JsonForge is a visual editor that lets you build Minecraft Bedrock JSON UI
screens with a dockable interface - drag elements onto a
canvas, tweak properties, drop in textures, export valid JSON UI for your
resource pack. It runs in any modern browser **and** as a native desktop
application via Electron, from a single codebase.

## Features

- **11 element types** out of the box: `panel`, `stack_panel`,
  `collection_panel`, `scrolling_panel`, `grid`, `image`, `label`, `button`,
  `input_panel`, `toggle`, `custom`.
- **Dock layout** (react-mosaic) with Design, Split and Code views. Drag
  splitters to resize, drag panel titles to rearrange.
- **Live code editor** that looks and feels like Visual Studio Code. Edit the
  JSON UI and the canvas follows, edit the canvas and the code follows. While
  the JSON is broken the canvas keeps its last valid state.
- **Grids**. Drop elements into cells, drag them between cells to move or swap
  them, add and remove rows and columns on the canvas.
- **Several screens per project**, linked by button actions and exported
  together.
- **MCP server** in the desktop app, so an AI client can read and edit the open
  project while you watch. Off by default and local only, see
  [docs/mcp.md](docs/mcp.md).
- **Problems list** that catches missing textures and screens, incomplete
  bindings and overfull grids before the game does.
- **Live, pixel-perfect canvas** - textures are drawn on a canvas with the
  same nine-slice algorithm the game uses, at the same scale, with real
  anchors. Edit/Preview toggle hides editor decorations to match the
  in-game look.
- **Addon export** - `.mcaddon` / `.mcpack` with the JSON UI, the textures,
  the manifests and, for form screens, the behavior pack script. Three
  targets: form, HUD overlay, or a restyled vanilla scoreboard with live
  names and scores.
- **Bundled preset textures** - five ore-UI style sets plus the Minecraft
  fonts, ready to drop onto elements.
- **Welcome screen** - Template gallery and
  Recent Projects on startup.
- **`.jfproject` bundled format** - one file that contains every screen, the
  bindings, and all textures (base64). The installer registers the
  extension and double-clicking opens JsonForge.
- **Drag-and-drop textures** from the Textures panel onto image elements or
  property fields.
- **Bindings editor** per element (`global`, `view`, `collection`,
  `collection_details`, `none`).
- **Undo / Redo** command history.
- **Native installer** on Windows (NSIS + portable), macOS (DMG), Linux
  (AppImage + deb). Desktop and Start Menu shortcuts.

## Using it

New to JSON UI? **[docs/usage.md](docs/usage.md)** walks through one full round
trip: draw a screen, wire live values, export a pack, load it in Minecraft.

## Quick start

```bash
git clone https://github.com/jfbedrock/jsonforge
cd jsonforge
npm install

npm run dev               # web at http://localhost:5173
npm run dev:electron      # desktop window
npm test                  # unit tests
```

Node 22 or newer is required.

## Build

```bash
npm run build             # static web bundle in dist/
npm run build:electron    # bundles desktop installer in installer/
```

Outputs land in `installer/` (NSIS setup, portable .exe, DMG, AppImage, deb).

## File formats

| Extension     | Purpose                                                        |
| ------------- | -------------------------------------------------------------- |
| `.jfproject`  | Bundled project (screens, bindings, textures). Use this format. |
| `.json`       | Raw Minecraft Bedrock JSON UI - import / export.               |

The installer registers `.jfproject` with JsonForge automatically.

## Keyboard

| Combo                            | Action            |
| -------------------------------- | ----------------- |
| `Ctrl/Cmd+N`                     | New project       |
| `Ctrl/Cmd+O`                     | Open `.jfproject` |
| `Ctrl/Cmd+S`                     | Save `.jfproject` |
| `Ctrl/Cmd+Shift+S`               | Save as a new file |
| `Ctrl/Cmd+Z`                     | Undo              |
| `Ctrl/Cmd+Shift+Z`               | Redo              |
| `Ctrl/Cmd+D`                     | Duplicate         |
| `Delete` / `Backspace`           | Delete selection  |
| Arrow keys                       | Nudge by one unit |
| `Shift`+arrows                   | Nudge by grid step |
| Wheel                            | Zoom toward cursor |
| Drag empty canvas / Alt+drag /<br/>middle-click / right-click / Space+drag | Pan canvas |

## Architecture

Two-layer service-oriented OOP (no inline business logic in entry points):

```
src/core/
├── base/         Service + ServiceRegistry + Module + ModuleMapping
├── di/           Container
├── event/        EventBus
├── element/      ElementType base + 11 concrete impls + ElementRegistry
├── property/     PropertyType + PropertySchema + CommonProperties
├── layout/       Anchor, stack and grid math shared by canvas and export
├── io/           JsonUiExporter, JsonUiImporter, ProjectSerializer, JfProjectFormat
├── addon/        Pack builder, screen serializer, script generator
├── validation/   ProjectValidator
├── mcp/          MCP tools and their dispatcher
└── services/     Platform, Persistence (IndexedDB), Project, ProjectFile,
                  Selection, History, Texture, Binding, Preset, Keyboard,
                  File, AutoSave, AddonExport, WorldInstall

src/platform/    PlatformBridge interface + Web + Electron implementations
src/state/       Zustand stores (editor, project)
src/ui/
├── layout/      MenuBar, Workspace, Problems, StatusBar, DockLayout
├── panels/      Toolbox, Hierarchy, Canvas, Properties, Textures, Bindings
├── canvas/      ElementRenderer, SelectionOverlay, grid drag and drop
├── code/        Monaco setup, theme, JSON UI schema, two way sync
├── mcp/         MCP section of the settings
├── properties/  PropertyField router + 10 typed fields
├── modals/      ModalShell, NewProject, ExportAddon, TexturePicker,
│                Settings, About
├── welcome/     WelcomeScreen (templates + recents)
└── icons/       Lucide icon registry per element type

electron/
├── main.ts      BrowserWindow, single-instance, file-association
├── mcp/         Local MCP server, token and origin checks
└── preload.ts   Exposes window.jsonforge contextBridge

tests/           vitest suites

build/icons/    Platform icon resources (consumed by electron-builder)
installer/      Generated installers (gitignored except README)
```

### Adding a new element type

1. Implement `ElementType` in `src/core/element/impl/MyElement.ts`. Return
   metadata, override `schema()` to declare properties.
2. Register in `src/core/element/ElementBootstrap.ts`.
3. Optionally add an icon in `src/ui/icons/elementIcons.ts`.

Toolbox, Hierarchy, exporter, and property panel pick it up automatically.

### Adding a new service

1. Extend `Service` in `src/core/services/MyService.ts`, set `getPriority()`.
2. Append to `Container.boot([...])` in `src/main.tsx`.

Lifecycle (`onLoad` → `onEnable` → `onDisable`) runs in priority order.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Bug reports and PRs welcome.

For security issues, see [SECURITY.md](./SECURITY.md) - do **not** open a
public issue.

## Acknowledgements

- [react-mosaic-component](https://github.com/nomcopter/react-mosaic) - dock layout
- [Monaco Editor](https://microsoft.github.io/monaco-editor/) - code editor
- [lucide-react](https://lucide.dev) - icons
- [zustand](https://github.com/pmndrs/zustand) - state
- [Minecraft Bedrock](https://www.minecraft.net/) (lol i know) - JSON UI target format
- Inspired by [SebTheSigma/JSON-UI-Maker](https://github.com/SebTheSigma/JSON-UI-Maker)
  and [Blockbench](https://www.blockbench.net/).

## License

[MIT](./LICENSE) © 2026 JsonForge Developer Team 
