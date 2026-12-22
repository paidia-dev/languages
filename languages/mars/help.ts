/** What hover and completion say of a word, whatever text it stands in. */
import type { Dialect, Help } from "./dialect.ts";
import type { Simulator } from "./simulator.ts";

/** The most forms of an instruction that a hover shows. */
const MAX_FORMS = 6;

/** The instructions by name, in the simulator's order, from its own descriptions. */
export function instructions(simulator: Simulator, dialect: Dialect): Map<string, Help> {
  const found = new Map<string, Help>();
  for (const { example, description, other = false } of dialect.instructions(simulator)) {
    const form = example.trim().replace(/\s+/g, " ");
    const name = /^\S+/.exec(form)?.[0] ?? "";
    const known = found.get(name);
    if (known) {
      if (known.forms.length < MAX_FORMS && !known.forms.includes(form)) known.forms.push(form);
      continue;
    }
    // `Title: what it does`; some have only one of the two.
    const [, title = "", rest = ""] = /^([^:]*?)\s*(?::\s*(.*))?$/s.exec(description.trim()) ?? [];
    const summary = [title, rest.charAt(0).toUpperCase() + rest.slice(1)]
      .filter(Boolean)
      .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`))
      .join(" ");
    found.set(name, { forms: [form], summary, other });
  }
  return found;
}
