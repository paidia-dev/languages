/** Hover and completion from what the compiler knows of a name (engine.ts). */
import type { CompletionItem } from "@paidia/worker";
import type { Described } from "./engine.ts";

/** A call for each list of arguments: `(map f coll)`. */
function calls({ name, arglists, special }: Described): string[] {
  // A special form's are whole forms.
  if (special) return arglists ?? [];
  return (arglists ?? []).map(
    (a) => `(${[name, a.slice(1, -1)].filter((p) => p !== "").join(" ")})`,
  );
}

/** Clojure's docstrings are plain text, wrapped and indented by hand. */
function prose(doc: string): string {
  const lines = doc.split("\n");
  const indents = lines
    .slice(1)
    .filter((l) => l.trim() !== "")
    .map((l) => l.search(/\S/));
  const indent = indents.length > 0 ? Math.min(...indents) : 0;
  return [lines[0] ?? "", ...lines.slice(1).map((l) => l.slice(indent))].join("\n");
}

export function hover(described: Described): string {
  const { name, ns, doc, macro, special } = described;
  const what = special ? "special form" : macro ? "macro" : "";
  const title = [ns ? `\`${ns}/${name}\`` : `\`${name}\``, what].filter((p) => p !== "").join(", ");
  const shown = calls(described);
  return [
    title,
    ...(shown.length > 0 ? [`\`\`\`clojurescript\n${shown.join("\n")}\n\`\`\``] : []),
    ...(doc ? [`\`\`\`text\n${prose(doc)}\n\`\`\``] : []),
  ].join("\n\n");
}

/** The completion item kinds of LSP. */
const FUNCTION = 3;
const VARIABLE = 6;
const MODULE = 9;
const KEYWORD = 14;

export function completionItem(
  described: Described,
  range: NonNullable<CompletionItem["textEdit"]>["range"],
): CompletionItem {
  const { label = described.name, doc, own, special, macro, namespace } = described;
  const kind = namespace
    ? MODULE
    : special || macro
      ? KEYWORD
      : described.function
        ? FUNCTION
        : VARIABLE;
  const detail = calls(described).join("  ");
  return {
    label,
    kind,
    ...(detail === "" ? {} : { detail }),
    ...(doc ? { documentation: prose(doc) } : {}),
    sortText: `${own ? 0 : 1}${label}`,
    textEdit: { range, newText: label },
  };
}
