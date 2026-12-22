/** Reads jslogo's language guide: a list of terms, each a form of a procedure, with their text. */

export interface Entry {
  /** The forms that name the procedure: `forward expr`, `(sum expr ...)`. */
  forms: string[];
  description: string;
  examples: string[];
}
/** By the procedure's name, in lower case. */
export type Reference = Record<string, Entry>;

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', nbsp: " " };

/** The text of a piece of HTML, `code` in backticks. */
function plain(html: string): string {
  return html
    .replace(/<(\/?)code>/g, "`")
    .replace(/<[^>]*>/g, "")
    .replace(/&(\w+);/g, (all, name: string) => ENTITIES[name] ?? all)
    .replace(/\s+/g, " ")
    .trim();
}

export function read(html: string): Reference {
  const reference: Reference = {};
  let forms: string[] = [];
  let entries: { forms: string[]; entry: Entry }[] = [];
  let described = false;
  const body = html.slice(html.indexOf("<dl>")).replace(/<!--[\s\S]*?-->/g, "");
  for (const [, tag = "", attributes = "", content = ""] of body.matchAll(
    /<(dt|dd|\/dl)\b([^>]*)>([\s\S]*?)(?=<(?:dt|dd|\/dl)\b|$)/g,
  )) {
    if (tag === "dt") {
      if (described) {
        forms = [];
        entries = [];
        described = false;
      }
      // A form that starts with an input is an operator's: it has no name.
      if (!/^\s*<code>\(?<var>/.test(content)) forms.push(plain(content).replaceAll("`", ""));
      continue;
    }
    if (tag !== "dd") continue;
    if (!described) {
      described = true;
      for (const form of forms) {
        const name = /^\(?([a-z][\w.?]*)/i.exec(form)?.[1]?.toLowerCase();
        if (!name) continue;
        const known = entries.find((e) => e.forms.includes(name));
        if (known) known.entry.forms.push(form);
        else {
          const entry: Entry = { forms: [form], description: "", examples: [] };
          entries.push({ forms: [name], entry });
          reference[name] ??= entry;
        }
      }
    }
    const text = plain(content);
    for (const { entry } of entries) {
      if (/example/.test(attributes)) {
        if (entry.examples.length < 2) entry.examples.push(text);
      } else entry.description = [entry.description, text].filter((t) => t !== "").join("\n\n");
    }
  }
  return reference;
}
