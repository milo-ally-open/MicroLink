import { useEffect, useRef, type CSSProperties } from "react";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, LanguageDescription, syntaxHighlighting, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { tags } from "@lezer/highlight";
import { drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";

export const codeHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--workspace-token-keyword)" },
  { tag: tags.controlKeyword, color: "var(--workspace-token-keyword)" },
  { tag: tags.operatorKeyword, color: "var(--workspace-token-keyword)" },
  { tag: tags.operator, color: "var(--workspace-token-operator)" },
  { tag: tags.string, color: "var(--workspace-token-string)" },
  { tag: tags.special(tags.string), color: "var(--workspace-token-string)" },
  { tag: tags.number, color: "var(--workspace-token-number)" },
  { tag: tags.bool, color: "var(--workspace-token-number)" },
  { tag: tags.null, color: "var(--workspace-token-number)" },
  { tag: tags.comment, color: "var(--workspace-token-comment)", fontStyle: "italic" },
  { tag: tags.typeName, color: "var(--workspace-token-type)" },
  { tag: tags.className, color: "var(--workspace-token-type)" },
  { tag: tags.namespace, color: "var(--workspace-token-type)" },
  { tag: tags.function(tags.variableName), color: "var(--workspace-token-function)" },
  { tag: tags.definition(tags.variableName), color: "var(--workspace-token-definition)" },
  { tag: tags.variableName, color: "var(--workspace-editor-fg)" },
  { tag: tags.propertyName, color: "var(--workspace-token-property)" },
  { tag: tags.attributeName, color: "var(--workspace-token-property)" },
  { tag: tags.attributeValue, color: "var(--workspace-token-string)" },
  { tag: tags.meta, color: "var(--workspace-token-meta)" },
  { tag: tags.heading, color: "var(--workspace-token-function)", fontWeight: "bold" },
  { tag: tags.punctuation, color: "var(--workspace-token-punctuation)" },
  { tag: tags.invalid, color: "var(--workspace-token-invalid)" }
]);

interface Props {
  fileName: string;
  languageFileName?: string;
  content: string;
  revision: number;
  zoomPercent: number;
  onChange: (content: string) => void;
  readOnly?: boolean;
}

/** Syntax-highlighted editor with lazy language modes and no completion or lint extensions. */
export function CodeEditorSurface({ fileName, languageFileName = fileName, content, revision, zoomPercent, onChange, readOnly = false }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let view: EditorView | null = null;

    const createEditor = async () => {
      let languageSupport: LanguageSupport | undefined;
      try {
        const description = LanguageDescription.matchFilename(languages, languageFileName);
        languageSupport = description ? await description.load() : undefined;
      } catch { /* Keep unknown or unavailable language files editable as plain text. */ }
      if (disposed) return;
      const lineSeparator = content.includes("\r\n") ? "\r\n" : content.includes("\r") ? "\r" : "\n";
      const normalizedContent = content.replace(/\r\n?/g, "\n");
      view = new EditorView({
        doc: normalizedContent,
        parent: host,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          foldGutter(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          syntaxHighlighting(codeHighlightStyle, { fallback: true }),
          ...(languageSupport ? [languageSupport] : []),
          highlightActiveLine(),
          EditorView.lineWrapping,
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString().replace(/\n/g, lineSeparator));
          })
        ]
      });
    };
    void createEditor();
    return () => {
      disposed = true;
      view?.destroy();
      host.replaceChildren();
    };
  }, [fileName, languageFileName, revision, readOnly]);

  return <div className="workspace-code-editor" ref={hostRef} aria-label={fileName} style={{ "--workspace-zoom": zoomPercent / 100 } as CSSProperties} />;
}
