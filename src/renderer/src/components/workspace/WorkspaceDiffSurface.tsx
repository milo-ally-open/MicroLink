import { useEffect, useRef } from "react";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { LanguageDescription, syntaxHighlighting, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { codeHighlightStyle } from "./CodeEditorSurface";

function cleanPatch(patch: string): string {
  return patch.split("\n").filter((line) => !line.startsWith("Index: ") && !line.startsWith("===")).join("\n");
}

function diffLines(view: EditorView): DecorationSet {
  const decorations = [];
  for (let lineNumber = 1; lineNumber <= view.state.doc.lines; lineNumber += 1) {
    const line = view.state.doc.line(lineNumber);
    const text = line.text;
    const className = text.startsWith("+") && !text.startsWith("+++") ? "workspace-diff-line-added"
      : text.startsWith("-") && !text.startsWith("---") ? "workspace-diff-line-deleted"
        : text.startsWith("@@") ? "workspace-diff-line-hunk" : "";
    if (className) decorations.push(Decoration.line({ class: className }).range(line.from));
  }
  return Decoration.set(decorations, true);
}

/** Read-only unified diff using the same CodeMirror language modes and token palette as the file workbench. */
export function WorkspaceDiffSurface({ fileName, patch }: { fileName: string; patch: string }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let view: EditorView | null = null;
    void (async () => {
      let languageSupport: LanguageSupport | undefined;
      try {
        const description = LanguageDescription.matchFilename(languages, fileName);
        languageSupport = description ? await description.load() : undefined;
      } catch { /* Unrecognized or unavailable language modes remain readable as plain text. */ }
      if (disposed) return;
      view = new EditorView({
        doc: cleanPatch(patch),
        parent: host,
        extensions: [
          EditorView.editable.of(false),
          EditorView.lineWrapping,
          syntaxHighlighting(codeHighlightStyle, { fallback: true }),
          ...(languageSupport ? [languageSupport] : []),
          EditorView.decorations.of(diffLines)
        ]
      });
    })();
    return () => { disposed = true; view?.destroy(); host.replaceChildren(); };
  }, [fileName, patch]);

  return <div className="workspace-code-editor workspace-diff-code" ref={hostRef} aria-label={`${fileName} diff`} />;
}
