/**
 * The language worker of the PHP package. Diagnostics are PHP's own, as
 * `php -l` gives them: the interpreter compiles the text and runs nothing, if
 * need be with the page's hidden code as a file of its own (files.ts).
 * Hover, completion and definitions know PHP's functions, classes and constants from the
 * declarations in its source (library.ts) and the names the text declares
 * (scan.ts).
 *
 * The run worker is a separate one (run.ts), so that a program that never ends
 * restarts the runner and not the editor.
 */
import { offsetAt } from "@paidia/protocol";
import {
  type CompletionItem,
  type Diagnostic,
  type Position,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { commentAbove, placeOf } from "../own-names.ts";
import { loadPhp, MAIN, type Php } from "./engine.ts";
import { check } from "./files.ts";
import { Library, type LibraryData, type LibraryMember } from "./library.ts";
import { diagnostics, placeless } from "./messages.ts";
import {
  blank,
  classOf,
  cursorAt,
  type Declarations,
  declarations,
  type DeclaredClass,
  shortName,
  type Word,
  wordAt,
} from "./scan.ts";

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

const COMMENTS = { line: /^(?:\/\/|#(?!\[))+/, block: ["/*", "*/"] } as const;

/** A declaration of the text as Markdown: the comment above it, and `more`, its line if that is not given. */
const declared = (text: string, entry: Entry & { line: number }, more?: string): string =>
  describe(
    entry,
    [commentAbove(text, entry.line, COMMENTS), more ?? `Declared on line ${entry.line + 1}.`]
      .filter(Boolean)
      .join("\n\n"),
  );

/** The function, class or constant that `word` names, if the text declares it. */
function own({ names, classes }: Declarations, word: string) {
  const key = word.toLowerCase();
  return (
    names.find((n) => n.kind === "function" && n.name.toLowerCase() === key) ??
    classes.find((c) => c.name.toLowerCase() === key) ??
    names.find((n) => n.kind === "constant" && n.name === word)
  );
}

/** The member that `word` names after `->` or `::`, where the text says of which class. */
function memberAt(
  library: Library,
  text: string,
  offset: number,
  word: Word,
  classes: DeclaredClass[],
) {
  const { operator, receiver } = word.access ?? {};
  if (receiver === undefined) return undefined;
  const type = classOf(text, offset, receiver, classes);
  if (type === undefined) return undefined;
  const key = word.word.toLowerCase();
  const members = library.members(type, classes).filter((m) => m.name.toLowerCase() === key);
  const method = members.find((m) => m.kind === "method");
  const isCalled = !word.variable && /^[\w\x80-\uffff]*\s*\(/.test(blank(text).slice(offset));
  if (isCalled) return method;
  const isProperty = operator === "->" || word.variable;
  // Only a method's name may have another case. One whose `(` is not typed yet has its own.
  const named = members.filter((m) => m.name === word.word);
  return (
    named.find((m) => m.kind !== "method" && (m.kind === "property") === isProperty) ??
    (word.variable ? undefined : named.find((m) => m === method))
  );
}

/**
 * Where the text declares the function, class, constant or member at `position`. A variable has no
 * answer: the scan does not know which function it is of.
 */
function definition(library: Library, document: TextDocument, position: Position) {
  const offset = offsetAt(document.text, position);
  const word = wordAt(document.text, offset);
  if (!word) return null;
  const found = declarations(document.text);
  if (word.access) {
    const member = memberAt(library, document.text, offset, word, found.classes);
    // One of a class of PHP's own has no line.
    if (member?.line === undefined) return null;
    const name = member.kind === "property" ? `$${member.name}` : member.name;
    return placeOf(document, member.line, name);
  }
  const entry = word.variable ? undefined : own(found, word.word);
  return entry ? placeOf(document, entry.line, entry.name) : null;
}

function hover(library: Library, text: string, position: Position): string | null {
  const offset = offsetAt(text, position);
  const word = wordAt(text, offset);
  if (!word) return null;
  const found = declarations(text);
  const { names, classes } = found;

  if (word.access) {
    const member = memberAt(library, text, offset, word, classes);
    if (!member) return null;
    const from = `From \`${member.from}\`.`;
    return member.line === undefined
      ? describe(member, from)
      : declared(text, { ...member, line: member.line }, from);
  }
  if (word.variable) {
    const variable = names.find((n) => n.kind === "variable" && n.name === word.word);
    if (!variable) return null;
    const type = classOf(text, offset, `$${word.word}`, classes);
    return describe({ signature: `${type === undefined ? "" : `${type} `}${variable.signature}` });
  }

  const entry = own(found, word.word);
  if (entry) return declared(text, entry);
  const key = word.word.toLowerCase();
  const known =
    library.functions.get(key) ?? library.classes.get(key) ?? library.constants.get(word.word);
  return known ? describe(known) : null;
}

function completion(library: Library, text: string, position: Position): CompletionItem[] {
  const offset = offsetAt(text, position);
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

async function start(): Promise<Server> {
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
  return {
    name: "php",
    capabilities: { completionProvider: { triggerCharacters: ["$", ">", ":"] } },
    diagnose: (document) => diagnose(document.text),
    hover: (document, position) => hover(library, document.text, position),
    completion: (document, position) => completion(library, document.text, position),
    requests: {
      "textDocument/definition": ({ position }, _, document) =>
        definition(library, document, position),
    },
  };
}

serve(start());
