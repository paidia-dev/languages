/** Where in a text something is meant: what the editor marks, and what a run says of an error. */
import type { Defined } from "./names.ts";
import { type Datum, type List, nameOf, operatorOf, read, type Span, within } from "./reader.ts";

export interface Problem extends Span {
  severity: "error" | "warning" | "hint";
  message: string;
}

/** The offset in UTF-16 units of a place that Common Lisp counts in characters. */
export function offsetOf(text: string, characters: number): number {
  let at = 0;
  for (const character of text) {
    if (characters-- <= 0) break;
    at += character.length;
  }
  return at;
}

/** The offset in characters of each of some places that are in the order of the text. */
export function* charactersBefore(text: string, offsets: Iterable<number>): Generator<number> {
  let at = 0;
  let characters = 0;
  for (const offset of offsets) {
    characters += [...text.slice(at, offset)].length;
    at = offset;
    yield characters;
  }
}

/** ECL's words for an error, without the names it gives a text that is no file. */
export const plain = (message: string): string =>
  message
    .replace(/^Reader error in file #<[^>]*>, position \d+:\n/, "")
    .replace(/(?: on| in file)? #<(?:string-)?input stream[^>]*>/, "");

/** A text in capitals with single spaces, as ECL prints a form. */
const flat = (text: string) =>
  text
    .replace(/;.*|#\|[\s\S]*?\|#/g, " ")
    .replace(/#?'([^\s()]+|\([^()]*\))/g, (all, of) =>
      all.startsWith("#") ? `(FUNCTION ${of})` : `(QUOTE ${of})`,
    )
    .replace(/\s+/g, " ")
    .replace(/ ?([()]) ?/g, "$1")
    .toUpperCase();

/** A list by its operator, which says better what is meant than all of it. */
const head = (list: Datum): Span => (list.type === "list" ? (list.items[0] ?? list) : list);

const lists = (form: Datum) =>
  [...within(form)].filter((d): d is List => d.type === "list" && d.plain);

/** What ECL told of the forms (`check` in driver.lisp), at the names it means. */
export function marks(
  text: string,
  forms: readonly Datum[],
  own: readonly Defined[],
  said: readonly [what: string, text: string][],
): Problem[] {
  const problems: Problem[] = [];
  const known = new Set(own.map((d) => d.name));
  const macros = new Set(own.filter((d) => d.kind === "macro").map((d) => d.name));
  for (const form of forms) {
    // A macro of the program can define what its form names.
    if (macros.has(operatorOf(form) ?? ""))
      for (const datum of within(form)) if (datum.type === "atom") known.add(nameOf(datum).name);
    // A function that another one defines when it is called.
    for (const { items } of lists(form).filter((list) => operatorOf(list) === "DEFUN"))
      if (items[1]?.type === "atom") known.add(nameOf(items[1]).name);
  }

  let form: Datum | undefined;
  let at = 0;
  const seen = new Set<string>();
  const add = (span: Span, severity: Problem["severity"], message: string) => {
    const key = `${span.start} ${message}`;
    if (!seen.has(key)) problems.push({ start: span.start, end: span.end, severity, message });
    seen.add(key);
  };

  for (const [what, words] of said) {
    if (what === "form") form = forms.find((f) => f.start === Number(words));
    if (!form) continue;
    switch (what) {
      case "at":
        at = form.start + offsetOf(text.slice(form.start, form.end), Number(words));
        break;
      case "unread": {
        const inside = [...within(form)].findLast((d) => d.type !== "list" && d.start < at);
        add(inside ?? head(form), "error", plain(words));
        break;
      }
      case "error": {
        const [, printed, message] = /^In form\n([\s\S]*)\n(.*)$/.exec(words) ?? [];
        const wanted = printed && flat(printed);
        const found =
          wanted && lists(form).find((l) => flat(text.slice(l.start, l.end)) === wanted);
        add(head(found || form), "error", message ?? words);
        break;
      }
      case "function":
        if (known.has(words)) break;
        for (const datum of within(form)) {
          const atom =
            datum.type === "marked" && datum.mark === "#'"
              ? datum.datum
              : datum.type === "list" && datum.plain
                ? datum.items[0]
                : undefined;
          if (atom?.type === "atom" && nameOf(atom).name === words)
            add(atom, "warning", `The function ${atom.text} is defined nowhere`);
        }
        break;
      case "variable":
        if (known.has(words) || /\(declare\s+\(special/i.test(text.slice(form.start, form.end)))
          break;
        for (const list of lists(form))
          for (const item of list.items.slice(1))
            if (item.type === "atom" && nameOf(item).name === words)
              add(item, "warning", `The variable ${item.text} is defined nowhere`);
        break;
      case "count": {
        const [, name = "", count = "", parameters = ""] =
          /^(\S+) (\d+) ([\s\S]*)$/.exec(words) ?? [];
        if (known.has(name)) break;
        for (const list of lists(form))
          if (operatorOf(list) === name && list.items.length - 1 === Number(count))
            add(
              head(list),
              "warning",
              `${name.toLowerCase()} takes ${parameters}, and is given ${count} argument${count === "1" ? "" : "s"}`,
            );
        break;
      }
    }
  }
  return problems;
}

/** One text of a program: the document, or what a page runs before it. */
export interface Part {
  name: string;
  text: string;
  /** How many of its first lines the reader does not see; of the setup, all. */
  hidden: number;
  document: boolean;
}

/** `main.lisp:3`; a line the reader does not see is one of the setup, counted from its start. */
export function placed(part: Part, offset: number): string {
  const line = part.text.slice(0, offset).split("\n").length;
  return part.document && line > part.hidden
    ? `${part.name}:${line - part.hidden}`
    : `setup.lisp:${line}`;
}

/** What a mark in the document covers: the form that begins at an offset, or its first line. */
export function formAt(text: string, offset: number): Span {
  const end = read(text).forms.find((f) => f.end > offset)?.end ?? text.length;
  const line = text.indexOf("\n", offset);
  return { start: offset, end: line < 0 ? end : Math.min(line, end) };
}
