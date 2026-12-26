/**
 * Completion for Java and Scala, whose compilers offer none in the browser: the names of classes, and
 * what follows one (`Math.`), from a list made in the build (class-names-gen.ts). It knows no types,
 * so nothing is offered after a value.
 */
import { offsetAt, positionAt } from "@paidia/protocol";
import type { CompletionItem, Server } from "@paidia/worker";

export type Member = [name: string, kind: number, detail: string];
export interface ClassNames {
  /** By package, then by name in it (`Map.Entry`): LSP's kind, and what follows the name. */
  packages: Record<string, Record<string, [kind: number, members: Member[]]>>;
  /** Classes that Scala has under a name of its own: `List`. */
  aliases: Record<string, string>;
}

/** How a language says which classes a program sees. */
export interface Visible {
  /** Comments, and what stands between quotes. */
  noCode: RegExp;
  /** The packages whose names need no import, in the order they are looked in. */
  packages(text: string): readonly string[];
  /** Whether a package in sight, or imported by its name, gives those in it: `mutable.ListBuffer`. */
  nested: boolean;
  /** The import of a class. */
  importing(name: string): string;
}

const MODULE = 9;
const NAME = "[A-Za-z_$][\\w$]*";
const PATH = new RegExp(`(?:${NAME}\\.)*(?:${NAME})?$`);

interface Found {
  pack: string;
  name: string;
}

/** What a program imports: the classes, by the name it gives them, and whole packages. */
function imports(code: string) {
  const classes = new Map<string, string>();
  const packages: string[] = [];
  const statement =
    /^[ \t]*import\s+(?:static\s+)?([\w$.]+?)(?:\.(\*|_|\{[^}]*\}))?(?:\s+as\s+([\w$]+))?\s*(?:;|$)/gm;
  for (const [, path = "", list, as] of code.matchAll(statement)) {
    if (list === "*" || list === "_") packages.push(path);
    else if (list === undefined) classes.set(as ?? path.slice(path.lastIndexOf(".") + 1), path);
    for (const [, name = "", as] of (list ?? "").matchAll(/([\w$]+)(?:\s*(?:as|=>)\s*([\w$]+))?/g))
      if (name !== "_") classes.set(as ?? name, `${path}.${name}`);
  }
  return { classes, packages };
}

/** The class that a whole path names: `java.util.Map.Entry`. */
function classAt({ packages }: ClassNames, path: string): Found | undefined {
  for (let cut = path.lastIndexOf("."); cut > 0; cut = path.lastIndexOf(".", cut - 1)) {
    const found = { pack: path.slice(0, cut), name: path.slice(cut + 1) };
    if (packages[found.pack]?.[found.name]) return found;
  }
  return undefined;
}

/** A statement at the head of a file: a package, or an import, which may go over several lines. */
const HEAD =
  /\s*(?:package\s+(?!object\b)[\w$.]+(?![\w$.]|\s*[:{])|import\b(?:\{[^{}]*\}|\s*[.,]\s*|[^\n;{.,])*)[ \t]*;?/y;

/** Where an import goes: after those at the head of the reader's text, before any declaration. */
function importPlace(text: string, noCode: RegExp, codeStart: number) {
  const nothing = [...text.matchAll(noCode)].map(({ index, 0: none }) => ({
    from: index,
    to: index + none.length,
  }));
  const code = text.replace(noCode, (none) => none.replace(/[^\n]/g, " "));
  let end = codeStart;
  HEAD.lastIndex = codeStart;
  // One whose braces are still open is not read.
  while (HEAD.test(code) && code[HEAD.lastIndex] !== "{") end = HEAD.lastIndex;
  const at = (offset: number, before = "") => {
    const place = positionAt(text, offset);
    return { range: { start: place, end: place }, before };
  };
  if (end === codeStart) return at(codeStart);
  // On a line of its own, unless more stands on that of the last one, or a comment goes on after it.
  const next = code.indexOf("\n", end) + 1;
  const isFree =
    next > 0 &&
    code.slice(end, next).trim() === "" &&
    !nothing.some(({ from, to }) => from < next && next < to);
  return isFree ? at(next) : at(end, "\n");
}

export function completion(
  names: ClassNames,
  visible: Visible,
  { text, codeStart = 0 }: { text: string; codeStart?: number },
  offset: number,
): CompletionItem[] {
  // A text that has no end hides what follows it, so the search begins at the start.
  for (const { index, 0: none } of text.matchAll(visible.noCode))
    if (index < offset && offset < index + none.length + (/["'/]$/.test(none) ? 0 : 1)) return [];
  const code = text.replace(visible.noCode, (none) => none.replace(/[^\n]/g, " "));
  const before = code.slice(0, offset);
  const path = PATH.exec(before)?.[0] ?? "";
  // What a value has is not known here.
  if (before.at(-path.length - 1) === ".") return [];

  const { packages, aliases } = names;
  const isImport = /^[ \t]*import\s+(?:static\s+)?[\w$.]*$/.test(before.split("\n").at(-1) ?? "");
  const owner = path.includes(".") ? path.slice(0, path.lastIndexOf(".")) : "";
  /** The packages that begin so, by their next part. */
  const below = (pack: string): CompletionItem[] => {
    const start = pack === "" ? "" : `${pack}.`;
    const parts = Object.keys(packages).flatMap((one) =>
      one.startsWith(start) ? [one.slice(start.length).split(".")[0] ?? ""] : [],
    );
    return [...new Set(parts)].map((label) => ({ label, kind: MODULE, detail: "package" }));
  };
  /** The classes of a package, or those in a class of it. */
  const classes = (pack: string, inside = ""): CompletionItem[] =>
    Object.entries(packages[pack] ?? {}).flatMap(([name, [kind]]) => {
      const label = name.slice(inside.length);
      return name.startsWith(inside) && !label.includes(".") ? [{ label, kind, detail: pack }] : [];
    });
  if (isImport && owner === "") return below("");

  const imported = imports(code);
  const seen = [...imported.packages, ...visible.packages(code)];
  if (owner !== "") {
    const [first = "", ...rest] = owner.split(".");
    // A class of the program's own hides the library's, and a value a package.
    const own =
      /\b(?:class|interface|enum|record|object|trait|val|var|def)\s+([\w$]+)|\b([a-z][\w$]*)\s*(?::(?!:)|<-|=>)/g;
    if ([...code.matchAll(own)].some(([, name, value]) => (name ?? value) === first)) return [];
    /** The packages that the name before the dot stands for. */
    const inside = [
      ...new Set([
        owner,
        ...(visible.nested
          ? [
              [imported.classes.get(first) ?? first, ...rest].join("."),
              ...seen.map((pack) => `${pack}.${owner}`),
            ]
          : []),
      ]),
    ];
    const pack = seen.find((pack) => packages[pack]?.[first]);
    const whole = imported.classes.get(first) ?? aliases[first] ?? (pack && `${pack}.${first}`);
    const found =
      (whole && classAt(names, [whole, ...rest].join("."))) ||
      classAt(names, owner) ||
      // Not imported yet: the diagnostic says so.
      Object.keys(packages)
        .filter((pack) => /^[A-Z]/.test(first) && packages[pack]?.[owner])
        .map((pack) => ({ pack, name: owner }))[0];
    const members = found ? (packages[found.pack]?.[found.name]?.[1] ?? []) : [];
    const items: CompletionItem[] = [
      ...members.map(([label, kind, detail]) => ({ label, kind, detail })),
      ...(found ? classes(found.pack, `${found.name}.`) : []),
      ...inside.flatMap((pack) => [...classes(pack), ...below(pack)]),
    ];
    // A package may have an object of its name, with some of the same names.
    return [...new Map(items.toReversed().map((item) => [item.label, item])).values()].toReversed();
  }

  // A class has a capital, by custom of both languages: a small letter begins a name of the program's.
  const letter = /^[A-Z]/.exec(path)?.[0];
  if (letter === undefined) return [];
  const { range, before: above } = importPlace(text, visible.noCode, codeStart);
  const items = Object.keys(packages).flatMap((pack) =>
    classes(pack)
      .filter(({ label }) => label.startsWith(letter) && !aliases[label])
      .map((item): CompletionItem => {
        const name = `${pack}.${item.label}`;
        const isSeen = seen.includes(pack) || imported.classes.get(item.label) === name;
        return {
          ...item,
          sortText: `${isSeen ? 0 : 1}${item.label}`,
          ...(isSeen
            ? {}
            : {
                additionalTextEdits: [{ range, newText: `${above}${visible.importing(name)}\n` }],
              }),
        };
      }),
  );
  const named = Object.entries(aliases)
    .filter(([label]) => label.startsWith(letter))
    .map(([label, detail]) => ({ label, kind: MODULE, detail, sortText: `0${label}` }));
  return [...named, ...items];
}

/** The answers of a language's server, whose list comes with the first request. */
export function completer(visible: Visible): Pick<Server, "completion"> {
  let names: Promise<ClassNames> | undefined;
  return {
    completion: async (document, position) => {
      names ??= fetch("class-names.json").then((r) => r.json());
      // One that did not come is asked for again.
      names.catch(() => {
        names = undefined;
      });
      return completion(await names, visible, document, offsetAt(document.text, position));
    },
  };
}
