/**
 * egglog's own documentation, read from the source of its crates: the comments on its commands,
 * and the definitions of its primitives, which give their types.
 */

/** A documentation comment as Markdown: its programs marked as egglog, its Rust links as text. */
export function markdown(lines: string[]): string {
  let text = lines
    .join("\n")
    .replaceAll("```text", "```egglog")
    .replace(/\[(`[^`\]]+`)\](?:\([^)]*\))?/g, "$1")
    .trim();
  // A program whose end mark was forgotten ends at the last empty line.
  if ((text.match(/^\s*```/gm)?.length ?? 0) % 2 === 1) {
    const at = text.lastIndexOf("\n\n");
    text = at < 0 ? `${text}\n\`\`\`` : `${text.slice(0, at)}\n\`\`\`${text.slice(at)}`;
  }
  return text;
}

/** The comment (`///`) above each variant of an `enum`, by the variant's name. */
export function variants(source: string, name: string): Map<string, string> {
  const lines = source.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`pub enum ${name}`));
  if (start < 0) throw new Error(`no enum ${name}`);
  const found = new Map<string, string>();
  let comment: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line === "}") break;
    const said = /^ {4}\/\/\/ ?(.*)$/.exec(line);
    const variant = /^ {4}([A-Z]\w*)/.exec(line);
    if (said) comment.push(said[1] ?? "");
    else if (variant?.[1]) {
      if (comment.length > 0) found.set(variant[1], markdown(comment));
      comment = [];
    }
  }
  return found;
}

/** A file's own comment (`//!`). */
export function fileComment(source: string): string {
  const lines = source.split("\n").filter((l) => l.startsWith("//!"));
  return markdown(lines.map((l) => l.slice(4)));
}

/** The comment (`///`) above an item, such as `pub struct For`. */
export function itemComment(source: string, item: string): string {
  const lines = source.split("\n");
  const at = lines.findIndex((l) => l.startsWith(item));
  if (at < 0) throw new Error(`no ${item}`);
  const comment: string[] = [];
  for (let i = at - 1; lines[i]?.startsWith("///"); i--) comment.unshift(lines[i]?.slice(4) ?? "");
  return markdown(comment);
}

/** The entries of a list "- **`(name …)`** — what it does", or "- `(name …)` …", by name. */
export function entries(comment: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const entry of comment.split(/^- /m).slice(1)) {
    const name = /^\**`\(([^\s)`]+)/.exec(entry)?.[1];
    const text = entry
      .split(/\n\n|\n#/)[0]
      ?.replace(/\n +/g, " ")
      .trim();
    if (name && text) found.set(name, text);
  }
  return found;
}

/** Rust's types of values, by the name egglog gives the sort. */
const SORTS: Record<string, string> = {
  S: "String",
  F: "f64",
  Q: "BigRat",
  Z: "BigInt",
  R: "Rational",
  "()": "Unit",
  "#": "any",
};

function sort(type: string): string {
  const text = type.trim();
  const container = /^@(\w+?)Container\b/.exec(text)?.[1];
  const part = /^#\s*\(self\.(\w+)\(\)\)$/.exec(text)?.[1];
  return container ?? part ?? SORTS[text] ?? text;
}

/** The types of each primitive, "(+ i64 i64) -?> i64", by name. */
export function primitives(sources: string[]): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const definition =
    /add_(?:literal_prim|primitive|primitive_with_validator)!\(\s*(?:&mut )?eg,\s*"([^"]+)"\s*=\s*(?:\{[^}]*\}\s*)?(?:\|([^|]*)\||\[([^\]]*)\])\s*(->|-\?>)\s*([^{]+?)\s*\{/g;
  for (const source of sources) {
    for (const [, name, fixed, any, arrow, output] of source.matchAll(definition)) {
      if (!name || !output) continue;
      const types = (fixed ?? any ?? "")
        .split(",")
        .map((p) => p.slice(p.indexOf(":") + 1).trim())
        .filter((p) => p !== "")
        .map(sort);
      const inputs = any === undefined ? types : types.map((t) => `${t}…`);
      const type = `(${[name, ...inputs].join(" ")}) ${arrow} ${sort(output)}`;
      found.set(name, [...new Set([...(found.get(name) ?? []), type])]);
    }
  }
  return found;
}

/** The options its parser knows (`:ruleset`), without those that only egglog writes. */
export function options(parser: string): string[] {
  const all = [...parser.matchAll(/"(:[a-z][a-z-]*)"/g)].map((m) => m[1] ?? "");
  return [...new Set(all)].filter((o) => !o.startsWith(":internal") && o !== ":file").sort();
}
