"use client";

import { loader } from "@monaco-editor/react";
import type * as MonacoNS from "monaco-editor";

export type Monaco = typeof MonacoNS;

let promise: Promise<Monaco> | null = null;

/** Loads the self-hosted Monaco build (public/monaco/vs) once. */
export function loadMonaco(): Promise<Monaco> {
  if (!promise) {
    loader.config({ paths: { vs: "/monaco/vs" } });
    promise = loader.init().then((monaco) => {
      defineTheme(monaco as unknown as Monaco);
      return monaco as unknown as Monaco;
    });
  }
  return promise;
}

function defineTheme(monaco: Monaco) {
  monaco.editor.defineTheme("codesync-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "6a7385", fontStyle: "italic" },
      { token: "keyword", foreground: "6d4fd8" },
      { token: "string", foreground: "1f7a4d" },
      { token: "number", foreground: "b45309" },
      { token: "type", foreground: "0b6bb8" },
    ],
    colors: {
      "editor.background": "#fbfbfd",
      "editor.foreground": "#1d2230",
      "editorLineNumber.foreground": "#a3a9b8",
      "editorLineNumber.activeForeground": "#6d4fd8",
      "editor.lineHighlightBackground": "#f1f2f7",
      "editor.selectionBackground": "#7c6cf238",
      "editorCursor.foreground": "#6d4fd8",
      "editorIndentGuide.background1": "#e6e8ef",
      "editorGutter.background": "#fbfbfd",
      "minimap.background": "#fbfbfd",
    },
  });
  monaco.editor.defineTheme("codesync", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "6b7894", fontStyle: "italic" },
      { token: "keyword", foreground: "c4a7ff" },
      { token: "string", foreground: "a5e3b8" },
      { token: "number", foreground: "f7b267" },
      { token: "type", foreground: "7cc6ff" },
      { token: "identifier.function", foreground: "82aaff" },
      { token: "delimiter", foreground: "a9b2c7" },
      { token: "tag", foreground: "7cc6ff" },
      { token: "attribute.name", foreground: "c4a7ff" },
    ],
    colors: {
      "editor.background": "#0f1218",
      "editor.foreground": "#dfe4ee",
      "editorLineNumber.foreground": "#3a4254",
      "editorLineNumber.activeForeground": "#a597ff",
      "editor.lineHighlightBackground": "#151a24",
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": "#7c6cf24d",
      "editor.inactiveSelectionBackground": "#7c6cf226",
      "editorCursor.foreground": "#c4bbff",
      "editorIndentGuide.background1": "#1c2230",
      "editorIndentGuide.activeBackground1": "#2f3850",
      "editorWhitespace.foreground": "#262d3d",
      "editorGutter.background": "#0f1218",
      "editorWidget.background": "#141822",
      "editorWidget.border": "#262d3d",
      "editorSuggestWidget.background": "#141822",
      "editorSuggestWidget.selectedBackground": "#232a3b",
      "editorHoverWidget.background": "#141822",
      "editorBracketMatch.background": "#7c6cf233",
      "editorBracketMatch.border": "#7c6cf2",
      "scrollbarSlider.background": "#ffffff14",
      "scrollbarSlider.hoverBackground": "#ffffff24",
      "minimap.background": "#0f1218",
      "diffEditor.insertedTextBackground": "#3ccf9126",
      "diffEditor.removedTextBackground": "#f26d6d26",
      "diffEditor.insertedLineBackground": "#3ccf9114",
      "diffEditor.removedLineBackground": "#f26d6d14",
    },
  });
}
