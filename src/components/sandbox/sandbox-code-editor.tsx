"use client";

import type { CodeEditorLanguage } from "@/components/sandbox/editor-language";
import {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
  type CSSProperties,
} from "react";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import {
  HighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { redo, undo } from "@codemirror/commands";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { yCollab, ySyncAnnotation } from "y-codemirror.next";
import { followPeer } from "@/modules/sandbox/collab/follow-peer";
import type { SandboxCollabEditorBinding } from "@/modules/sandbox/collab/use-project-collaboration";
import {
  DEFAULT_EDITOR_PREFS,
  type EditorPrefs,
} from "@/modules/theme/appearance-catalog";
import { useAppearanceOptional } from "@/modules/theme/appearance-provider";

export interface EditorPreferenceConfig {
  fontSizePx: string;
  wrapperStyle: CSSProperties;
  tabSize: number;
  indentString: string;
  lineWrapping: boolean;
  lineNumbers: boolean;
}

export function buildEditorPreferenceConfig(
  editorPrefs: EditorPrefs,
): EditorPreferenceConfig {
  const fontSizePx = `${editorPrefs.fontSize}px`;
  return {
    fontSizePx,
    wrapperStyle: {
      "--codit-editor-font-size": fontSizePx,
      fontSize: fontSizePx,
    } as CSSProperties,
    tabSize: editorPrefs.tabSize,
    indentString: " ".repeat(editorPrefs.tabSize),
    lineWrapping: editorPrefs.lineWrapping,
    lineNumbers: editorPrefs.lineNumbers,
  };
}


const coditEditorTheme = EditorView.theme({
  "&": {
    backgroundColor: "var(--bg-code)",
    color: "#ECEEF2",
    fontFamily: "var(--font-mono)",
    fontSize: "var(--codit-editor-font-size, 13px)",
    lineHeight: "1.6",
    height: "100%",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: "var(--font-mono)",
    fontSize: "var(--codit-editor-font-size, 13px)",
  },
  ".cm-content": {
    caretColor: "var(--accent-primary)",
    padding: "10px 0",
    fontSize: "var(--codit-editor-font-size, 13px)",
  },
  ".cm-line": {
    padding: "0 12px",
  },
  ".cm-gutters": {
    backgroundColor: "var(--bg-code)",
    color: "#858B9A",
    borderRight: "1px solid #23262F",
    userSelect: "none",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "rgba(245, 158, 11, 0.12)",
    color: "#ECEEF2",
    fontWeight: "600",
  },
  ".cm-activeLine": {
    backgroundColor: "rgba(245, 158, 11, 0.06)",
  },
  ".cm-selectionBackground, ::selection": {
    backgroundColor: "rgba(245, 158, 11, 0.22)",
  },
  "&.cm-focused": {
    outline: "none",
  },
  "&.cm-focused .cm-cursor": {
    borderLeftColor: "var(--accent-primary)",
    borderLeftWidth: "2px",
  },
  "&.cm-focused .cm-selectionBackground": {
    backgroundColor: "rgba(245, 158, 11, 0.26)",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--bg-elevated)",
    border: "1px solid var(--border-subtle)",
    borderRadius: "6px",
    color: "var(--text-primary)",
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.25)",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--accent-primary)",
    color: "var(--accent-primary-fg)",
  },
  ".cm-matchingBracket": {
    backgroundColor: "rgba(16, 185, 129, 0.20)",
    outline: "1px solid rgba(16, 185, 129, 0.50)",
  },
  ".cm-ySelection": {
    borderRadius: "2px",
  },
  ".cm-ySelectionCaret": {
    position: "relative",
    borderLeft: "2px solid",
    marginLeft: "-1px",
    marginRight: "-1px",
    boxSizing: "border-box",
    display: "inline",
  },
  ".cm-ySelectionInfo": {
    position: "absolute",
    top: "-1.35em",
    left: "-1px",
    fontSize: "10px",
    fontFamily: "var(--font-mono)",
    fontWeight: "600",
    lineHeight: "1.2",
    padding: "1px 5px",
    borderRadius: "4px 4px 4px 0",
    color: "#111318",
    whiteSpace: "nowrap",
    pointerEvents: "none",
    userSelect: "none",
    zIndex: "20",
  },
});

const coditHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--accent-primary)", fontWeight: "600" },
  { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: "#ECEEF2" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--octopy-accent)" },
  { tag: [tags.function(tags.variableName), tags.labelName], color: "#FBBF24" },
  { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: "#F59E0B" },
  { tag: [tags.definition(tags.name), tags.separator], color: "#ECEEF2" },
  { tag: [tags.typeName, tags.className, tags.number, tags.changed, tags.annotation, tags.modifier, tags.self, tags.namespace], color: "#38BDF8" },
  { tag: [tags.operator, tags.operatorKeyword, tags.url, tags.escape, tags.regexp, tags.link], color: "var(--octopy-accent)" },
  { tag: [tags.meta, tags.comment], color: "#8E95A5", fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.tagName, color: "#F87171" },
  { tag: [tags.string, tags.special(tags.string)], color: "#34D399" },
  { tag: tags.atom, color: "#F59E0B" },
  { tag: tags.bool, color: "#F59E0B", fontWeight: "600" },
  { tag: tags.invalid, color: "#EF4444", textDecoration: "underline wavy" },
]);

export interface SandboxCodeEditorHandle {
  insertText: (text: string, cursorOffset?: number) => void;
  moveCursor: (direction: "left" | "right") => void;
  focus: () => void;
  undo: () => void;
  redo: () => void;
  scrollCursorIntoView: () => void;
}

export interface EditorCursorPosition {
  line: number;
  col: number;
}

interface SandboxCodeEditorProps {
  value: string;
  language: CodeEditorLanguage;
  ariaLabel: string;
  onChange: (nextValue: string) => void;
  onRunShortcut?: () => void;
  onFormatShortcut?: () => void;
  onSaveShortcut?: () => void;
  onCursorChange?: (pos: EditorCursorPosition) => void;
  minHeight?: string;
  readOnly?: boolean;
  collabBinding?: SandboxCollabEditorBinding | null;
  /** Colega cujo cursor a tela acompanha. */
  followUserId?: string | null;
  onFollowStop?: () => void;
}

export const SandboxCodeEditor = forwardRef<
  SandboxCodeEditorHandle,
  SandboxCodeEditorProps
>(function SandboxCodeEditor(
  {
    value,
    language,
    ariaLabel,
    onChange,
    onRunShortcut,
    onFormatShortcut,
    onSaveShortcut,
    onCursorChange,
    minHeight = "280px",
    readOnly = false,
    collabBinding = null,
    followUserId = null,
    onFollowStop,
  },
  ref,
) {
  const cmRef = useRef<ReactCodeMirrorRef | null>(null);
  const appearance = useAppearanceOptional();
  const editorPrefs = appearance?.editorPrefs ?? DEFAULT_EDITOR_PREFS;
  const prefConfig = useMemo(
    () => buildEditorPreferenceConfig(editorPrefs),
    [editorPrefs],
  );
  const isCollab = Boolean(collabBinding);
  // Entrar na sessão em dupla recria o editor: foco e cursor passam para o novo.
  const caretRef = useRef({ focused: false, head: 0 });

  useImperativeHandle(
    ref,
    () => ({
      insertText(text: string, cursorOffset = 0) {
        const view = cmRef.current?.view;
        if (!view || readOnly) {
          return;
        }
        const { from, to } = view.state.selection.main;
        const nextAnchor = Math.max(0, from + text.length + cursorOffset);
        view.dispatch({
          changes: { from, to, insert: text },
          selection: { anchor: nextAnchor },
          effects: EditorView.scrollIntoView(nextAnchor, { y: "nearest" }),
        });
        view.focus();
      },
      moveCursor(direction: "left" | "right") {
        const view = cmRef.current?.view;
        if (!view) {
          return;
        }
        const head = view.state.selection.main.head;
        const nextPos =
          direction === "left"
            ? Math.max(0, head - 1)
            : Math.min(view.state.doc.length, head + 1);
        view.dispatch({
          selection: { anchor: nextPos },
          effects: EditorView.scrollIntoView(nextPos, { y: "nearest" }),
        });
        view.focus();
      },
      undo() {
        const view = cmRef.current?.view;
        if (view && !readOnly) undo(view);
      },
      redo() {
        const view = cmRef.current?.view;
        if (view && !readOnly) redo(view);
      },
      focus() {
        cmRef.current?.view?.focus();
      },
      scrollCursorIntoView() {
        const view = cmRef.current?.view;
        if (!view) {
          return;
        }
        const head = view.state.selection.main.head;
        view.dispatch({
          effects: EditorView.scrollIntoView(head, { y: "nearest" }),
        });
      },
    }),
    [readOnly],
  );

  const basicSetupConfig = useMemo(
    () => ({
      lineNumbers: prefConfig.lineNumbers,
      highlightActiveLineGutter: prefConfig.lineNumbers,
      highlightSpecialChars: true,
      history: !isCollab,
      foldGutter: prefConfig.lineNumbers,
      drawSelection: true,
      dropCursor: true,
      allowMultipleSelections: true,
      indentOnInput: true,
      bracketMatching: true,
      closeBrackets: true,
      autocompletion: true,
      rectangularSelection: true,
      crosshairCursor: false,
      highlightActiveLine: true,
      highlightSelectionMatches: true,
      closeBracketsKeymap: true,
      defaultKeymap: true,
      searchKeymap: true,
      historyKeymap: !isCollab,
      foldKeymap: true,
      completionKeymap: true,
      lintKeymap: false,
      tabSize: prefConfig.tabSize,
    }),
    [isCollab, prefConfig.lineNumbers, prefConfig.tabSize],
  );

  const extensions = useMemo<Extension[]>(() => {
    const langExt: Extension[] = [];
    if (language === "html") {
      langExt.push(html({ autoCloseTags: true, matchClosingTags: true }));
    } else if (language === "css") {
      langExt.push(css());
    } else if (language === "javascript") {
      langExt.push(javascript());
    } else if (language === "typescript") {
      langExt.push(javascript({ typescript: true }));
    } else if (language === "jsx") {
      langExt.push(javascript({ jsx: true }));
    }

    const shortcutsExt = Prec.highest(
      keymap.of([
        {
          key: "Mod-Enter",
          preventDefault: true,
          run: () => {
            onRunShortcut?.();
            return true;
          },
        },
        {
          key: "F5",
          preventDefault: true,
          run: () => {
            onRunShortcut?.();
            return true;
          },
        },
        {
          key: "Mod-s",
          preventDefault: true,
          run: () => {
            onSaveShortcut?.();
            return true;
          },
        },
        {
          key: "Shift-Alt-f",
          preventDefault: true,
          run: () => {
            onFormatShortcut?.();
            return true;
          },
        },
      ]),
    );

    const cursorListenerExt = EditorView.updateListener.of((update) => {
      if (update.selectionSet || update.docChanged || update.focusChanged) {
        caretRef.current = {
          focused: update.view.hasFocus,
          head: update.state.selection.main.head,
        };
      }
      if (update.selectionSet || update.docChanged) {
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        onCursorChange?.({
          line: line.number,
          col: head - line.from + 1,
        });
        // Quem lê outro trecho não é puxado de volta quando a outra pessoa digita.
        if (update.docChanged && update.transactions.some((tr) => tr.docChanged && !tr.annotation(ySyncAnnotation))) {
          update.view.dispatch({
            effects: EditorView.scrollIntoView(head, { y: "nearest" }),
          });
        }
      }
    });

    const fontSizeTheme = EditorView.theme({
      "&": {
        fontSize: prefConfig.fontSizePx,
      },
      ".cm-scroller": {
        fontSize: prefConfig.fontSizePx,
      },
      ".cm-content": {
        fontSize: prefConfig.fontSizePx,
      },
      ".cm-gutters": {
        fontSize: prefConfig.fontSizePx,
      },
    });

    const baseExtensions: Extension[] = [
      ...langExt,
      coditEditorTheme,
      fontSizeTheme,
      syntaxHighlighting(coditHighlightStyle),
      Prec.high(EditorState.tabSize.of(prefConfig.tabSize)),
      Prec.high(indentUnit.of(prefConfig.indentString)),
      EditorView.contentAttributes.of({ "aria-label": ariaLabel, tabindex: "0" }),
      shortcutsExt,
      cursorListenerExt,
    ];

    if (collabBinding) {
      baseExtensions.push(
        yCollab(collabBinding.yText, collabBinding.awareness, {
          undoManager: collabBinding.undoManager,
        }),
      );
      if (followUserId && onFollowStop) {
        baseExtensions.push(
          followPeer({ ...collabBinding, userId: followUserId, onStop: onFollowStop }),
        );
      }
    }

    if (prefConfig.lineWrapping) {
      baseExtensions.push(EditorView.lineWrapping);
    }

    return baseExtensions;
  }, [
    ariaLabel,
    collabBinding,
    followUserId,
    language,
    onCursorChange,
    onFollowStop,
    onFormatShortcut,
    onRunShortcut,
    onSaveShortcut,
    prefConfig.fontSizePx,
    prefConfig.indentString,
    prefConfig.lineWrapping,
    prefConfig.tabSize,
  ]);

  const initialCollabValue = useMemo(
    () => (collabBinding ? collabBinding.yText.toString() : ""),
    [collabBinding],
  );

  return (
    <div
      className="codit-cm-wrapper flex-1 overflow-hidden codit-code-surface bg-[var(--bg-code)] font-mono"
      style={prefConfig.wrapperStyle}
      data-editor-font-size={editorPrefs.fontSize}
      data-editor-tab-size={editorPrefs.tabSize}
    >
      <CodeMirror
        ref={cmRef}
        onCreateEditor={(view) => {
          const { focused, head } = caretRef.current;
          if (!focused) return;
          view.dispatch({ selection: { anchor: Math.min(head, view.state.doc.length) } });
          view.focus();
        }}
        key={collabBinding ? `collab-${collabBinding.yText.doc?.clientID}` : "local"}
        value={isCollab ? initialCollabValue : value}
        // Sem altura aqui, o editor cresce com o código e nada rola: o excesso fica cortado.
        className="h-full"
        height="100%"
        minHeight={minHeight}
        theme="none"
        readOnly={readOnly}
        extensions={extensions}
        onChange={isCollab ? undefined : onChange}
        basicSetup={basicSetupConfig}
      />
    </div>
  );
});
