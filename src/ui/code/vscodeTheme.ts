import type * as Monaco from "monaco-editor";

export const VSCODE_DARK_MODERN_THEME = "jf-vscode-dark-modern";

/** Defines a standalone VS Code Dark Modern theme with JSON token coloring. */
export function registerVsCodeDarkModernTheme(monaco: typeof Monaco): void {
  monaco.editor.defineTheme(VSCODE_DARK_MODERN_THEME, {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "string.key.json", foreground: "9CDCFE" },
      { token: "string.value.json", foreground: "CE9178" },
      { token: "string", foreground: "CE9178" },
      { token: "number.json", foreground: "B5CEA8" },
      { token: "number", foreground: "B5CEA8" },
      { token: "keyword.json", foreground: "569CD6" },
      { token: "keyword", foreground: "569CD6" },
      { token: "comment", foreground: "6A9955", fontStyle: "italic" },
      { token: "delimiter.bracket.json", foreground: "CCCCCC" },
      { token: "delimiter.array.json", foreground: "CCCCCC" },
      { token: "delimiter.colon.json", foreground: "CCCCCC" },
      { token: "delimiter.comma.json", foreground: "CCCCCC" }
    ],
    colors: {
      "editor.background": "#1F1F1F",
      "editor.foreground": "#CCCCCC",
      "editorLineNumber.foreground": "#6E7681",
      "editorLineNumber.activeForeground": "#CCCCCC",
      "editorCursor.foreground": "#AEAFAD",
      "editor.selectionBackground": "#264F78",
      "editor.inactiveSelectionBackground": "#3A3D41",
      "editor.lineHighlightBackground": "#282828",
      "editor.lineHighlightBorder": "#282828",
      "editorIndentGuide.background1": "#404040",
      "editorIndentGuide.activeBackground1": "#707070",
      "editorBracketHighlight.foreground1": "#FFD700",
      "editorBracketHighlight.foreground2": "#DA70D6",
      "editorBracketHighlight.foreground3": "#179FFF",
      "editorBracketHighlight.unexpectedBracket.foreground": "#F14C4C",
      "editorStickyScroll.background": "#1F1F1F",
      "editorStickyScrollHover.background": "#2A2D2E",
      "editorGutter.background": "#1F1F1F",
      "editorWidget.background": "#202020",
      "editorWidget.border": "#454545",
      "editorSuggestWidget.background": "#202020",
      "editorSuggestWidget.border": "#454545",
      "editorSuggestWidget.selectedBackground": "#04395E",
      "editorSuggestWidget.highlightForeground": "#2AAAFF",
      "editorHoverWidget.background": "#202020",
      "editorHoverWidget.border": "#454545",
      "editorOverviewRuler.border": "#2B2B2B",
      "minimap.background": "#1F1F1F",
      "scrollbarSlider.background": "#79797955",
      "scrollbarSlider.hoverBackground": "#64646499",
      "scrollbarSlider.activeBackground": "#BFBFBF88",
      "focusBorder": "#0078D4"
    }
  });
}
