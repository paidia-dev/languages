/**
 * The language worker of the PHP package. Diagnostics are PHP's own, as
 * `php -l` gives them: the interpreter compiles the text and runs nothing, if
 * need be with the page's hidden code as a file of its own (files.ts).
 * Hover and completion know PHP's functions, classes and constants from the
 * declarations in its source (library.ts) and the names the text declares
 * (scan.ts).
 *
 * The run worker is a separate one (run.ts), so that a program that never ends
 * restarts the runner and not the editor.
 */
import { type CompletionItem, type Diagnostic, type Position, serve } from "@paidia/worker";
import { loadPhp, MAIN, type Php } from "./engine.ts";
import { check } from "./files.ts";
import { Library, type LibraryData, type LibraryMember } from "./library.ts";
import { diagnostics, placeless } from "./messages.ts";
import { classOf, cursorAt, declarations, shortName, wordAt } from "./scan.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const KIND = {
  method: 2,
  function: 3,
  variable: 6,
  class: 7,
  property: 10,
  keyword: 14,
  case: 20,
  constant: 21,
} as const;

/** The reserved words a statement or an expression uses. */
const KEYWORDS =
  "abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or parent print private protected public readonly require require_once return self static switch throw trait try unset use var while xor yield true false null int float string bool void mixed never iterable object".split(
    " ",
  );

/** The offset of an LSP position (a line and a UTF-16 column) in `text`. */
function offsetOf(text: string, position: Position): number {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return Math.min(offset + position.character, text.length);
}

interface Entry {
  signature: string;
  notes?: string[];
}

/** An entry as Markdown; the opening tag is what the grammar colours PHP after. */
const describe = (entry: Entry, rest?: string): string =>
  [
    `\`\`\`php\n<?php\n${entry.signature}\n\`\`\``,
    ...(entry.notes ?? []),
    ...(rest === undefined ? [] : [rest]),
  ].join("\n\n");

const declaredOn = (line: number) => `Declared on line ${line + 1}.`;

function hover(library: Library, text: string, position: Position): string | null {
  const offset = offsetOf(text, position);
  const word = wordAt(text, offset);
  if (!word) return null;
  const { names, classes } = declarations(text);

  if (word.access) {
    const { operator, receiver } = word.access;
    if (receiver === undefined) return null;
    const type = classOf(text, offset, receiver, classes);
    if (type === undefined) return null;
    const isProperty = operator === "->" || word.variable;
    const member = library
      .members(type, classes)
      .filter((m) => m.name.toLowerCase() === word.word.toLowerCase())
      .sort((a, b) => Number(b.kind === "method") - Number(a.kind === "method"))
      .find((m) => m.kind === "method" || (m.kind === "property") === isProperty);
    return member ? describe(member, `From \`${member.from}\`.`) : null;
  }
  if (word.variable) {
    const own = names.find((n) => n.kind === "variable" && n.name === word.word);
    if (!own) return null;
    const type = classOf(text, offset, `$${word.word}`, classes);
    return describe({ signature: `${type === undefined ? "" : `${type} `}${own.signature}` });
  }

  const key = word.word.toLowerCase();
  const called = names.find((n) => n.kind === "function" && n.name.toLowerCase() === key);
  if (called) return describe(called, declaredOn(called.line));
  const own = classes.find((c) => c.name.toLowerCase() === key);
  if (own) return describe(own, declaredOn(own.line));
  const constant = names.find((n) => n.kind === "constant" && n.name === word.word);
  if (constant) return describe(constant, declaredOn(constant.line));
  const known =
    library.functions.get(key) ?? library.classes.get(key) ?? library.constants.get(word.word);
  return known ? describe(known) : null;
}

function completion(library: Library, text: string, position: Position): CompletionItem[] {
  const offset = offsetOf(text, position);
  const cursor = cursorAt(text, offset);
  if (!cursor) return [];
  // The word being typed declares itself: the text without it is what is there.
  const others = text.slice(0, offset - cursor.word.length) + text.slice(offset);
  const { names, classes } = declarations(others);
  const item = (label: string, kind: number, entry?: Entry): CompletionItem => ({
    label,
    kind,
    ...(entry
      ? {
          detail: entry.signature,
          ...(entry.notes
            ? { documentation: { kind: "markdown", value: entry.notes.join("\n\n") } }
            : {}),
          ...(entry.notes?.some((n) => n.startsWith("Deprecated")) ? { deprecated: true } : {}),
        }
      : {}),
  });

  if (cursor.access) {
    const { operator, receiver } = cursor.access;
    const type = receiver === undefined ? undefined : classOf(text, offset, receiver, classes);
    const inherits = /^(?:parent|self|static)$/i.test(receiver ?? "");
    const fits = (m: LibraryMember): boolean => {
      if (operator === "->") return m.kind === "method" || (m.kind === "property" && !m.isStatic);
      if (cursor.variable) return m.kind === "property" && m.isStatic;
      return m.isStatic ? m.kind !== "property" : m.kind === "method" && inherits;
    };
    // A receiver of no known class: the members the text's own classes have.
    const members =
      type === undefined
        ? operator === "->"
          ? classes.flatMap((c) => c.members)
          : []
        : library.members(type, classes);
    const seen = new Set<string>();
    return members
      .filter((m) => fits(m) && !(m.name.startsWith("__") && operator === "->"))
      .filter((m) => !seen.has(`${m.kind} ${m.name}`) && seen.add(`${m.kind} ${m.name}`))
      .map((m) => item(m.name, KIND[m.kind], m));
  }
  if (cursor.variable)
    return [
      ...names.filter((n) => n.kind === "variable").map((n) => item(n.name, KIND.variable)),
      ...["this", "argv", "argc", "_SERVER", "_ENV", "GLOBALS"]
        .filter((name) => !names.some((n) => n.kind === "variable" && n.name === name))
        .map((name) => item(name, KIND.variable)),
    ];

  // After a letter, only the names that start with it: the library has thousands.
  const first = cursor.word[0]?.toLowerCase();
  const starts = (name: string) =>
    first === undefined || shortName(name)[0]?.toLowerCase() === first;
  const list = <T extends { name: string }>(entries: Iterable<T>, kind: number) =>
    [...entries]
      .filter((e) => starts(e.name))
      .map((e) => item(e.name, kind, e as unknown as Entry));
  const own = new Set([...names, ...classes].map((n) => n.name.toLowerCase()));
  const isNew = (entry: { name: string }) => !own.has(entry.name.toLowerCase());
  const onlyClasses = /\b(?:new|extends|implements|instanceof)\s+\\?$/.test(
    text.slice(0, offset - cursor.word.length),
  );
  const classItems = [
    ...list(classes, KIND.class),
    ...list([...library.classes.values()].filter(isNew), KIND.class),
  ];
  if (onlyClasses) return classItems;
  return [
    ...list(
      names.filter((n) => n.kind === "function"),
      KIND.function,
    ),
    ...list(
      names.filter((n) => n.kind === "constant"),
      KIND.constant,
    ),
    ...list([...library.functions.values()].filter(isNew), KIND.function),
    ...classItems,
    ...list(library.constants.values(), KIND.constant),
    ...KEYWORDS.filter(starts).map((k) => item(k, KIND.keyword)),
  ];
}

async function start() {
  const [create, library] = await Promise.all([
    loadPhp(),
    fetch("library.json")
      .then((r) => r.json() as Promise<LibraryData>)
      .then((data) => new Library(data)),
  ]);
  let php: Promise<Php> = create();
  // The first check starts the interpreter: done here, the reader's first one is quick.
  (await php).lint("");
  const diagnose = async (text: string): Promise<Diagnostic[]> => {
    const checker = await php;
    try {
      return check(text, (one) => checker.lint(one).reports).flatMap(({ file, reports }) =>
        diagnostics(file, MAIN, reports).map((d) => ({ ...d, message: placeless(d.message) })),
      );
    } catch {
      // The host's own stack ran out (a text nested very deep), and left the instance in an
      // unknown state: start another, for which the other documents' checks wait too.
      php = create();
      await php;
      return [
        {
          range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
          severity: 1,
          source: "php",
          message: "PHP's compiler ran out of stack on this text",
        },
      ];
    }
  };
  serve({
    name: "php",
    capabilities: { completionProvider: { triggerCharacters: ["$", ">", ":"] } },
    diagnose: (document) => diagnose(document.text),
    hover: (document, position) => hover(library, document.text, position),
    completion: (document, position) => completion(library, document.text, position),
  });
}

world.starting(start());
