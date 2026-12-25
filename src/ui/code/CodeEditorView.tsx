import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Editor, { OnMount } from "@monaco-editor/react";
import type * as Monaco from "monaco-editor";
import {
  AlertCircle,
  AlertTriangle,
  AlignLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Search,
  Terminal,
  X
} from "lucide-react";
import { Container } from "../../core/di/Container";
import { ProjectService } from "../../core/services/ProjectService";
import { JsonUiExporter } from "../../core/io/JsonUiExporter";
import { JsonUiImporter } from "../../core/io/JsonUiImporter";
import { reconcileImportedTree } from "../../core/io/jsonui/reconcile";
import {
  BreadcrumbSegment,
  ControlBlockLocation,
  JsonAstNode,
  buildLineIndex,
  findBreadcrumbsAtOffset,
  findElementIdAtOffset,
  indexControlBlocks,
  mapBlocksToElements,
  parseJsoncAst
} from "../../core/io/jsonui/locator";
import { useProjectStore } from "../../state/projectStore";
import { initMonaco, refreshJsonUiSchema } from "./monacoSetup";
import { VSCODE_DARK_MODERN_THEME } from "./vscodeTheme";
import "./code.css";

interface ProblemItem {
  severity: "error" | "warning";
  message: string;
  line: number;
  column: number;
}

type SyncState = "synced" | "editing" | "error";

const APPLY_DEBOUNCE_MS = 220;
const PARSER_MARKER_OWNER = "jsonforge-parser";

function extractErrorPosition(text: string, err: unknown): { line: number; column: number } {
  const message = err instanceof Error ? err.message : String(err);

  const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
  if (lineColMatch) {
    return {
      line: Math.max(1, Number(lineColMatch[1])),
      column: Math.max(1, Number(lineColMatch[2]))
    };
  }

  const posMatch = /position\s+(\d+)/i.exec(message);
  if (posMatch) {
    const offset = Number(posMatch[1]);
    if (Number.isFinite(offset)) {
      return buildLineIndex(text).offsetToPosition(offset);
    }
  }

  return { line: 1, column: 1 };
}

function getActiveExport(exporter: JsonUiExporter): { text: string; fileName: string; namespace: string } {
  if (!Container.isBooted()) {
    return { text: "{}", fileName: "ui.json", namespace: "" };
  }
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  if (!project.hasProject()) {
    return { text: "{}", fileName: "ui.json", namespace: "" };
  }
  const meta = project.getMeta();
  const root = project.getRoot();
  const screen = project.getActiveScreen();
  const baseName = (screen?.name || root.name || meta.namespace || "ui")
    .trim()
    .replace(/\.json$/i, "")
    .replace(/[^A-Za-z0-9_.-]+/g, "_") || "ui";
  const { text } = exporter.export(meta.namespace, root);
  return { text, fileName: `${baseName}.json`, namespace: meta.namespace };
}

export default function CodeEditorView() {
  const version = useProjectStore(s => s.version);
  const activeScreenId = useProjectStore(s => s.activeScreenId);
  const primarySelection = useProjectStore(s => s.primarySelection);
  const dirty = useProjectStore(s => s.dirty);

  const exporter = useMemo(() => new JsonUiExporter(), []);
  const importer = useMemo(() => new JsonUiImporter(), []);

  const [monacoReady, setMonacoReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const [fileName, setFileName] = useState("ui.json");
  const [namespace, setNamespace] = useState("");
  const [cursorPos, setCursorPos] = useState({ line: 1, column: 1 });
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbSegment[]>([]);
  const [problems, setProblems] = useState<ProblemItem[]>([]);
  const [showProblems, setShowProblems] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>("synced");
  const [copied, setCopied] = useState(false);
  const [editorMounted, setEditorMounted] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);

  const lastProjectExportRef = useRef<string>("");
  const lastScreenIdRef = useRef<string | null>(null);
  const isApplyingFromCodeRef = useRef(false);
  const isSettingModelRef = useRef(false);
  const suppressCursorSelectRef = useRef(false);
  const lastCursorSelectedIdRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const decorationIdsRef = useRef<string[]>([]);
  const astCacheRef = useRef<{ versionId: number; text: string; ast: JsonAstNode | null; blocks: ControlBlockLocation[] } | null>(null);

  // Load Monaco strictly from local bundle with explicit error handling.
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    initMonaco()
      .then(instance => {
        if (cancelled) return;
        monacoRef.current = instance;
        setMonacoReady(true);
      })
      .catch(err => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [retryToken]);

  // Isolate editor keys (including Monaco EditContext div) from window canvas
  // shortcuts while letting Ctrl+S / Cmd+S reach the application save handler.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === "s") return;
      event.stopPropagation();
    };
    el.addEventListener("keydown", onKeyDown);
    return () => el.removeEventListener("keydown", onKeyDown);
  }, []);

  // Cleanup pending debounce timer on unmount.
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  const getParsedDocument = useCallback(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!model) return null;
    const versionId = model.getVersionId();
    if (astCacheRef.current && astCacheRef.current.versionId === versionId) {
      return astCacheRef.current;
    }
    const text = model.getValue();
    const ast = parseJsoncAst(text);
    const blocks = indexControlBlocks(text, ast);
    astCacheRef.current = { versionId, text, ast, blocks };
    return astCacheRef.current;
  }, []);

  const refreshProblems = useCallback(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!monaco || !model) return;

    const markers = monaco.editor.getModelMarkers({ resource: model.uri });
    const hasJsonWorkerErrors = markers.some(
      m => m.owner === "json" && m.severity === monaco.MarkerSeverity.Error
    );

    const items: ProblemItem[] = [];
    for (const marker of markers) {
      if (hasJsonWorkerErrors && marker.owner === PARSER_MARKER_OWNER) continue;
      if (marker.severity === monaco.MarkerSeverity.Error) {
        items.push({
          severity: "error",
          message: marker.message,
          line: marker.startLineNumber,
          column: marker.startColumn
        });
      } else if (marker.severity === monaco.MarkerSeverity.Warning) {
        items.push({
          severity: "warning",
          message: marker.message,
          line: marker.startLineNumber,
          column: marker.startColumn
        });
      }
    }
    setProblems(items);
  }, []);

  const updateSelectionDecoration = useCallback((block: ControlBlockLocation | null) => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    const nextDecorations: Monaco.editor.IModelDeltaDecoration[] = block
      ? [
          {
            range: new monaco.Range(block.keyLine, 1, block.keyLine, 1),
            options: {
              isWholeLine: true,
              className: "jf-code__selected-line",
              linesDecorationsClassName: "jf-code__selected-glyph"
            }
          }
        ]
      : [];
    decorationIdsRef.current = editor.deltaDecorations(decorationIdsRef.current, nextDecorations);
  }, []);

  const updateBreadcrumbsForPosition = useCallback(
    (line: number, column: number) => {
      const editor = editorRef.current;
      const model = editor?.getModel();
      if (!model) return;
      const doc = getParsedDocument();
      if (!doc) return;
      const offset = model.getOffsetAt({ lineNumber: line, column });
      setBreadcrumbs(findBreadcrumbsAtOffset(doc.text, offset, doc.ast));
    },
    [getParsedDocument]
  );

  const applyCodeToProject = useCallback(
    (nextText: string) => {
      const editor = editorRef.current;
      const monaco = monacoRef.current;
      const model = editor?.getModel();
      if (!monaco || !model || !Container.isBooted()) return;

      const project = Container.resolve<ProjectService>(ProjectService.NAME);
      if (!project.hasProject()) return;

      try {
        const imported = importer.import(nextText);
        monaco.editor.setModelMarkers(model, PARSER_MARKER_OWNER, []);

        const prevRoot = project.getRoot();
        const reconciled = reconcileImportedTree(prevRoot, imported.root, imported.bindings ?? {});

        isApplyingFromCodeRef.current = true;
        try {
          const store = useProjectStore.getState();
          if (imported.namespace && imported.namespace !== project.getMeta().namespace) {
            store.setNamespace(imported.namespace);
          }
          store.replaceActiveRoot(reconciled.root, reconciled.bindings, "Edit JSON");
          const canonical = exporter.export(project.getMeta().namespace, project.getRoot()).text;
          lastProjectExportRef.current = canonical;
          setNamespace(project.getMeta().namespace);
        } finally {
          isApplyingFromCodeRef.current = false;
        }

        setSyncState("synced");
        refreshProblems();
      } catch (err) {
        const existingJsonErrors = monaco.editor
          .getModelMarkers({ resource: model.uri, owner: "json" })
          .filter(m => m.severity === monaco.MarkerSeverity.Error);

        if (existingJsonErrors.length === 0) {
          const pos = extractErrorPosition(nextText, err);
          monaco.editor.setModelMarkers(model, PARSER_MARKER_OWNER, [
            {
              severity: monaco.MarkerSeverity.Error,
              message: err instanceof Error ? err.message : String(err),
              startLineNumber: pos.line,
              startColumn: pos.column,
              endLineNumber: pos.line,
              endColumn: pos.column + 1
            }
          ]);
        } else {
          monaco.editor.setModelMarkers(model, PARSER_MARKER_OWNER, []);
        }

        setSyncState("error");
        refreshProblems();
      }
    },
    [exporter, importer, refreshProblems]
  );

  // Sync external project changes (canvas, properties, undo/redo, screen switch) into Monaco.
  useEffect(() => {
    if (!editorMounted) return;
    if (isApplyingFromCodeRef.current) return;

    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !model) return;

    const { text: canonical, fileName: nextFileName, namespace: nextNs } = getActiveExport(exporter);
    setFileName(nextFileName);
    setNamespace(nextNs);

    const screenChanged = activeScreenId !== lastScreenIdRef.current;
    const treeChanged = canonical !== lastProjectExportRef.current;
    if (!screenChanged && !treeChanged) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    lastScreenIdRef.current = activeScreenId;
    lastProjectExportRef.current = canonical;

    if (model.getValue() !== canonical) {
      const prevPos = editor.getPosition();
      const prevScrollTop = editor.getScrollTop();
      isSettingModelRef.current = true;
      suppressCursorSelectRef.current = true;
      try {
        model.setValue(canonical);
        monaco.editor.setModelMarkers(model, PARSER_MARKER_OWNER, []);
        if (!screenChanged && prevPos) {
          const maxLine = model.getLineCount();
          const lineNumber = Math.min(prevPos.lineNumber, maxLine);
          const column = Math.min(prevPos.column, model.getLineMaxColumn(lineNumber));
          editor.setPosition({ lineNumber, column });
          editor.setScrollTop(prevScrollTop);
        }
      } finally {
        isSettingModelRef.current = false;
        suppressCursorSelectRef.current = false;
      }
      const pos = editor.getPosition();
      if (pos) updateBreadcrumbsForPosition(pos.lineNumber, pos.column);
    }

    setSyncState("synced");
    refreshProblems();
  }, [version, activeScreenId, editorMounted, exporter, refreshProblems, updateBreadcrumbsForPosition]);

  // Sync canvas selection into Monaco (reveal block without stealing focus).
  useEffect(() => {
    if (!editorMounted || !Container.isBooted()) return;
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;

    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    if (!project.hasProject() || !primarySelection) {
      updateSelectionDecoration(null);
      return;
    }

    const doc = getParsedDocument();
    if (!doc) return;
    const mapping = mapBlocksToElements(doc.blocks, project.getRoot());
    const block = mapping.byId.get(primarySelection) ?? null;
    updateSelectionDecoration(block);

    if (lastCursorSelectedIdRef.current === primarySelection) {
      lastCursorSelectedIdRef.current = null;
      return;
    }

    if (!block) return;

    editor.revealLineInCenterIfOutsideViewport(block.keyLine);
    if (!editor.hasTextFocus()) {
      suppressCursorSelectRef.current = true;
      try {
        editor.setPosition({ lineNumber: block.keyLine, column: block.keyStartColumn });
        setCursorPos({ line: block.keyLine, column: block.keyStartColumn });
        updateBreadcrumbsForPosition(block.keyLine, block.keyStartColumn);
      } finally {
        suppressCursorSelectRef.current = false;
      }
    }
  }, [primarySelection, version, editorMounted, getParsedDocument, updateBreadcrumbsForPosition, updateSelectionDecoration]);

  const handleMount: OnMount = useCallback(
    (editor, monaco) => {
      editorRef.current = editor;
      monacoRef.current = monaco as unknown as typeof Monaco;
      refreshJsonUiSchema();

      const { text: initialText, fileName: nextFileName, namespace: nextNs } = getActiveExport(exporter);
      setFileName(nextFileName);
      setNamespace(nextNs);
      lastProjectExportRef.current = initialText;
      lastScreenIdRef.current = useProjectStore.getState().activeScreenId;

      const model = editor.getModel();
      if (model && model.getValue() !== initialText) {
        isSettingModelRef.current = true;
        try {
          model.setValue(initialText);
        } finally {
          isSettingModelRef.current = false;
        }
      }

      editor.onDidChangeCursorPosition(e => {
        const line = e.position.lineNumber;
        const column = e.position.column;
        setCursorPos({ line, column });
        updateBreadcrumbsForPosition(line, column);

        if (suppressCursorSelectRef.current || !editor.hasTextFocus()) return;
        if (!Container.isBooted()) return;
        const project = Container.resolve<ProjectService>(ProjectService.NAME);
        if (!project.hasProject()) return;
        const currentModel = editor.getModel();
        if (!currentModel) return;

        const doc = getParsedDocument();
        if (!doc) return;
        const offset = currentModel.getOffsetAt(e.position);
        const mapping = mapBlocksToElements(doc.blocks, project.getRoot());
        const elementId = findElementIdAtOffset(doc.blocks, mapping, offset);
        if (elementId && elementId !== useProjectStore.getState().primarySelection) {
          lastCursorSelectedIdRef.current = elementId;
          useProjectStore.getState().selectOnly(elementId);
        }
      });

      const markerSub = (monaco as unknown as typeof Monaco).editor.onDidChangeMarkers(uris => {
        const currentModel = editor.getModel();
        if (!currentModel) return;
        if (uris.some(u => u.toString() === currentModel.uri.toString())) {
          refreshProblems();
        }
      });

      editor.onDidDispose(() => {
        markerSub.dispose();
      });

      updateBreadcrumbsForPosition(1, 1);
      setEditorMounted(true);
    },
    [exporter, getParsedDocument, refreshProblems, updateBreadcrumbsForPosition]
  );

  const handleChange = useCallback(
    (nextValue: string | undefined) => {
      if (isSettingModelRef.current || nextValue === undefined) return;
      setSyncState("editing");
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        applyCodeToProject(nextValue);
      }, APPLY_DEBOUNCE_MS);
    },
    [applyCodeToProject]
  );

  const runAction = useCallback((actionId: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const action = editor.getAction(actionId);
    if (action) void action.run();
    else editor.trigger("jf-code", actionId, null);
  }, []);

  const jumpToLocation = useCallback((line: number, column: number) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.revealPositionInCenter({ lineNumber: line, column });
    editor.setPosition({ lineNumber: line, column });
    editor.focus();
  }, []);

  const copyAll = useCallback(() => {
    const text = editorRef.current?.getValue() ?? lastProjectExportRef.current;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      })
      .catch(() => undefined);
  }, []);

  const errorCount = problems.filter(p => p.severity === "error").length;
  const warningCount = problems.filter(p => p.severity === "warning").length;

  if (loadError) {
    return (
      <div className="jf-code" ref={rootRef}>
        <div className="jf-code__state">
          <AlertCircle size={22} color="#f14c4c" />
          <div className="jf-code__state-title">Failed to load the code editor</div>
          <div className="jf-code__state-msg">{loadError}</div>
          <button
            type="button"
            className="jf-code__state-btn"
            onClick={() => setRetryToken(t => t + 1)}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="jf-code" ref={rootRef}>
      <div className="jf-code__tabs">
        <div className="jf-code__tab-list">
          <div className="jf-code__tab" title={namespace ? `${namespace} / ${fileName}` : fileName}>
            <span className="jf-code__tab-icon">{"{}"}</span>
            <span className="jf-code__tab-name">{fileName}</span>
            {errorCount > 0 && <span className="jf-code__tab-error">{errorCount}</span>}
            {(dirty || syncState === "editing") && <span className="jf-code__tab-dirty" title="Unsaved changes" />}
          </div>
        </div>
        <div className="jf-code__actions">
          <button
            type="button"
            className="jf-code__action-btn"
            title="Format Document (Shift+Alt+F)"
            onClick={() => runAction("editor.action.formatDocument")}
          >
            <AlignLeft size={14} />
          </button>
          <button
            type="button"
            className="jf-code__action-btn"
            title="Find and Replace (Ctrl+F)"
            onClick={() => runAction("actions.find")}
          >
            <Search size={14} />
          </button>
          <button
            type="button"
            className="jf-code__action-btn"
            title="Command Palette (F1)"
            onClick={() => runAction("editor.action.quickCommand")}
          >
            <Terminal size={14} />
          </button>
          <button
            type="button"
            className="jf-code__action-btn"
            title={copied ? "Copied" : "Copy JSON"}
            onClick={copyAll}
          >
            {copied ? <Check size={14} color="#89d185" /> : <Copy size={14} />}
          </button>
        </div>
      </div>

      <div className="jf-code__breadcrumbs">
        <button
          type="button"
          className={"jf-code__crumb" + (breadcrumbs.length === 0 ? " jf-code__crumb--active" : "")}
          onClick={() => jumpToLocation(1, 1)}
        >
          <span>{fileName}</span>
        </button>
        {breadcrumbs.map((seg, idx) => (
          <span key={`${seg.offset}-${idx}`} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
            <span className="jf-code__crumb-sep">
              <ChevronRight size={12} />
            </span>
            <button
              type="button"
              className={"jf-code__crumb" + (idx === breadcrumbs.length - 1 ? " jf-code__crumb--active" : "")}
              onClick={() => jumpToLocation(seg.line, seg.column)}
            >
              <span
                className={
                  "jf-code__crumb-dot " +
                  (seg.kind === "control"
                    ? "jf-code__crumb-dot--control"
                    : seg.kind === "array"
                      ? "jf-code__crumb-dot--array"
                      : "jf-code__crumb-dot--property")
                }
              />
              <span>{seg.label}</span>
            </button>
          </span>
        ))}
      </div>

      <div className="jf-code__editor">
        {monacoReady ? (
          <Editor
            height="100%"
            defaultLanguage="json"
            theme={VSCODE_DARK_MODERN_THEME}
            defaultValue={"{}"}
            loading={<div className="jf-code__state">Initializing editor...</div>}
            onMount={handleMount}
            onChange={handleChange}
            options={{
              automaticLayout: true,
              fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', Consolas, 'Courier New', monospace",
              fontSize: 13,
              lineHeight: 20,
              tabSize: 2,
              insertSpaces: true,
              lineNumbers: "on",
              minimap: { enabled: true },
              bracketPairColorization: { enabled: true },
              guides: {
                bracketPairs: true,
                indentation: true,
                highlightActiveIndentation: true
              },
              stickyScroll: { enabled: true },
              folding: true,
              foldingHighlight: true,
              showFoldingControls: "mouseover",
              scrollBeyondLastLine: false,
              smoothScrolling: true,
              cursorBlinking: "smooth",
              renderLineHighlight: "all",
              fixedOverflowWidgets: true,
              quickSuggestions: { strings: true, other: true, comments: false },
              suggestOnTriggerCharacters: true,
              hover: { enabled: true },
              formatOnPaste: true,
              autoClosingBrackets: "always",
              autoClosingQuotes: "always",
              find: { addExtraSpaceOnTop: true, autoFindInSelection: "multiline" }
            }}
          />
        ) : (
          <div className="jf-code__state">Loading editor...</div>
        )}
      </div>

      {showProblems && (
        <div className="jf-code__problems">
          <div className="jf-code__problems-head">
            <span>Problems ({problems.length})</span>
            <button
              type="button"
              className="jf-code__action-btn"
              title="Close Problems"
              onClick={() => setShowProblems(false)}
            >
              <X size={13} />
            </button>
          </div>
          <div className="jf-code__problems-list">
            {problems.length === 0 ? (
              <div className="jf-code__problems-empty">No problems detected in {fileName}.</div>
            ) : (
              problems.map((item, idx) => (
                <button
                  type="button"
                  key={`${item.line}-${item.column}-${idx}`}
                  className="jf-code__problem-row"
                  onClick={() => jumpToLocation(item.line, item.column)}
                >
                  {item.severity === "error" ? (
                    <AlertCircle size={13} className="jf-code__problem-icon--error" />
                  ) : (
                    <AlertTriangle size={13} className="jf-code__problem-icon--warning" />
                  )}
                  <span className="jf-code__problem-msg">{item.message}</span>
                  <span className="jf-code__problem-pos">
                    [{item.line}, {item.column}]
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      <div className="jf-code__statusbar">
        <div className="jf-code__status-left">
          <button
            type="button"
            className="jf-code__status-item jf-code__status-item--clickable"
            title="Toggle Problems"
            onClick={() => setShowProblems(v => !v)}
          >
            <AlertCircle size={12} color={errorCount > 0 ? "#f14c4c" : "#cccccc"} />
            <span>{errorCount}</span>
            <AlertTriangle size={12} color={warningCount > 0 ? "#cca700" : "#cccccc"} />
            <span>{warningCount}</span>
          </button>
          {syncState === "error" ? (
            <span className="jf-code__status-item jf-code__status-item--error">
              Invalid JSON, canvas kept
            </span>
          ) : syncState === "editing" ? (
            <span className="jf-code__status-item jf-code__status-item--warn">
              Applying...
            </span>
          ) : (
            <span className="jf-code__status-item jf-code__status-item--ok">
              <CheckCircle2 size={12} />
              <span>Synced</span>
            </span>
          )}
        </div>

        <div className="jf-code__status-right">
          <button
            type="button"
            className="jf-code__status-item jf-code__status-item--clickable"
            title="Go to Line"
            onClick={() => runAction("editor.action.gotoLine")}
          >
            Ln {cursorPos.line}, Col {cursorPos.column}
          </button>
          <span className="jf-code__status-item">Spaces: 2</span>
          <span className="jf-code__status-item">UTF-8</span>
          <span className="jf-code__status-item">LF</span>
          <span className="jf-code__status-item">JSON</span>
        </div>
      </div>
    </div>
  );
}
