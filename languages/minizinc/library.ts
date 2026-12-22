/**
 * The documentation of MiniZinc's standard library, from its own sources: each function, predicate,
 * annotation and constant with a `/** … *\/` comment above it. The build writes it to
 * `library-docs.json` for hover and completion (build.ts).
 */
import { plainComment, readModel } from "./model.ts";

export interface LibraryDoc {
  /** How it is declared, for the first few kinds of arguments. */
  signatures: string[];
  /** Markdown. */
  text: string;
  /** What to include for it; nothing for what is always there. */
  include?: string;
}

export type LibraryDocs = Record<string, LibraryDoc>;

const MAX_SIGNATURES = 4;

const SIGNS: Record<string, string> = {
  bigvee: "∨",
  bigwedge: "∧",
  bigoplus: "⊕",
  oplus: "⊕",
  wedge: "∧",
  vee: "∨",
  lceil: "⌈",
  rceil: "⌉",
  lfloor: "⌊",
  rfloor: "⌋",
  sqrt: "√",
  not: "¬",
  forall: "∀",
  exists: "∃",
  in: "∈",
  notin: "∉",
  neq: "≠",
  leq: "≤",
  le: "≤",
  geq: "≥",
  ge: "≥",
  leftrightarrow: "↔",
  rightarrow: "→",
  Rightarrow: "⇒",
  land: "∧",
  lor: "∨",
  lnot: "¬",
  cap: "∩",
  cup: "∪",
  subseteq: "⊆",
  supseteq: "⊇",
  times: "×",
  cdot: "·",
  ldots: "…",
  dots: "…",
  sum: "∑",
  prod: "∏",
  infty: "∞",
};

/** The little TeX of the comments, with signs for its commands. */
const plainMath = (math: string) =>
  math
    .replace(/\\[ap]\s+(\w+)/g, "$1")
    .replace(/\\(?:mathit|mathrm|mathbf|mbox|text)\{([^}]*)\}/g, "$1")
    .replace(/\\([A-Za-z]+)/g, (_, name: string) => SIGNS[name] ?? name)
    .replace(/(?<!\\)[{}]/g, "")
    .replace(/\\([{}|, ])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** MiniZinc's documentation marks as Markdown. */
function markdown(text: string): string {
  const [body = "", ...params] = text
    .replace(/@group\s+\S+\s*/, "")
    .replace(
      /\\([([])\s*([\s\S]*?)\s*\\[)\]]/g,
      (_, _open, math: string) => `\`${plainMath(math)}\``,
    )
    .replace(/\\(?:end)?code\b/g, "")
    .replace(/\\[abops]\s+(\w+)/g, "`$1`")
    .split(/^\s*@param\s+/m);
  const plain = body
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, " ").trim())
    .join("\n\n")
    .trim();
  const list = params.map((param) => {
    const [, name = "", words = ""] = /^(\w+):?\s*([\s\S]*)$/.exec(param) ?? [];
    return `- \`${name}\`: ${words.replace(/\s*\n\s*/g, " ").trim()}`;
  });
  return [plain, ...(list.length > 0 ? [list.join("\n")] : [])].join("\n\n");
}

/** The documentation in the library's files, by their path as a model includes them. */
export function readLibrary(files: Record<string, string>): LibraryDocs {
  const docs: LibraryDocs = {};
  for (const [path, text] of Object.entries(files)) {
    // The solvers' own constraints are not for models.
    if (/\.deprecated\.mzn$|internal|^flatzinc_builtins|^nosets|^redefinitions/.test(path))
      continue;
    const declarations = readModel(text).map((declaration) => ({
      ...declaration,
      signature: declaration.signature
        .replace(/\( /g, "(")
        .replace(/, \)/g, ")")
        .replace(/ :: \w+/g, ""),
    }));
    // Only what a documentation comment stands above.
    for (const { name, signature, comment, token } of declarations) {
      if (comment === "" || !/^\w+$/.test(name) || /^(?:fzn|mzn)_|_(?:reif|imp)$/.test(name))
        continue;
      const before = text.slice(0, token.start);
      const start = before.lastIndexOf("/**");
      const end = before.indexOf("*/", start);
      if (start < 0 || end < 0 || before.slice(end).includes(";")) continue;
      const words = plainComment(before.slice(start, end + 2));
      if (words.startsWith("@groupdef")) continue;
      docs[name] ??= {
        signatures: [],
        text: markdown(words),
        ...(path.startsWith("stdlib") ? {} : { include: path }),
      };
      const { signatures } = docs[name];
      if (signatures.length < MAX_SIGNATURES && !signatures.includes(signature))
        signatures.push(signature);
    }
    // `alldifferent' is `all_different' without a comment of its own.
    const documented = new Set(Object.keys(docs));
    for (const { name, signature } of declarations) {
      const same = [...documented].find((n) => n.replaceAll("_", "") === name);
      const doc = same === undefined ? undefined : docs[same];
      if (documented.has(name) || doc?.include !== path) continue;
      docs[name] ??= { ...doc, signatures: [] };
      docs[name].signatures.push(signature);
    }
  }
  return docs;
}
