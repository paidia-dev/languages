/**
 * The names a program declares, for hover, completion, definitions and uses: read from Flang's own
 * table of them (`-fdebug-dump-symbols`), in which each scope is there with its names, but not where
 * it is in the text. That the lines say, in which a program unit or a type begins and ends.
 */
import type { Position, Range } from "@paidia/protocol";

export type Kind = "procedure" | "interface" | "type" | "variable";

interface Symbol {
  name: string;
  /** `ALLOCATABLE`, `INTENT(IN)`, `Function`. */
  attributes: string[];
  /** What it is: `ObjectEntity type: REAL(4) shape: :,:`. */
  is: string;
}
/** A scope, or a procedure's, a type's or a block's in it. */
interface Scope {
  kind: string;
  name: string;
  symbols: Symbol[];
  scopes: Scope[];
}

const SCOPE = /^( *)(\w+) scope: ?(.*?) ?size=\d+ alignment=\d+/;
const SYMBOL =
  /^( *)((?:operator|assignment|read|write)\([^)]*\)|[a-z]\w*)((?:, [^,:(]+(?:\([^)]*\))?)*)((?: \(\w+(?:, \w+)*\))*)(?: size=\d+ offset=\d+)?: (.*)$/;

/** The table: a scope that holds those of the text and of the modules it uses. */
export function read(dump: string): Scope {
  const none: Scope = { kind: "Global", name: "", symbols: [], scopes: [] };
  /** The scopes that are open, each with its indentation. */
  const open: [Scope, number][] = [[none, -1]];
  for (const line of dump.split("\n")) {
    const [, indent, kind = "", name = ""] = SCOPE.exec(line) ?? [];
    if (indent !== undefined) {
      while ((open.at(-1)?.[1] ?? -1) >= indent.length) open.pop();
      const scope: Scope = { kind, name: name.toLowerCase(), symbols: [], scopes: [] };
      open.at(-1)?.[0].scopes.push(scope);
      open.push([scope, indent.length]);
      continue;
    }
    const [, , called, attributes = "", flags = "", is = ""] = SYMBOL.exec(line) ?? [];
    if (called !== undefined)
      open.at(-1)?.[0].symbols.push({
        name: called,
        attributes: `${attributes}${flags}`.match(/[A-Z_]\w*(?:\([^)]*\))?/g) ?? [],
        is,
      });
  }
  return none.scopes[0] ?? none;
}

const BEGIN =
  /^\s*(?:(?!end\b)[a-z][\w(),=*: ]*?[ \t)])?(program|module|submodule|function|subroutine|interface|type)\b(?:\s*\([^)]*\))?(.*)$/i;
const END =
  /^\s*end\s*(?:(?:program|module|submodule|function|subroutine|procedure|interface|type)\b.*)?$/i;
/** A line's code: texts and the comment are blanks. */
export const codeOf = (line: string) =>
  line.replace(/'[^']*'?|"[^"]*"?|!.*/g, (text) => " ".repeat(text.length));

/** For each line, the names of the program units and types that it is in, the outermost first. */
export function paths(text: string): string[][] {
  const open: { kind: string; names: string[] }[] = [];
  return text.split(/\r\n|\r|\n/).map((line) => {
    const code = codeOf(line);
    // A line that ends one is still in it.
    const names = () => open.flatMap(({ kind, names }) => (kind === "interface" ? [] : names));
    if (END.test(code)) {
      const path = names();
      open.pop();
      return path;
    }
    const [, word = "", rest = ""] = BEGIN.exec(code) ?? [];
    const kind = word.toLowerCase();
    const list = open.at(-1)?.kind === "interface";
    let name = /^\s*(\w+)/.exec(rest)?.[1];
    if (kind === "type") {
      // `type(point) :: p' and `type is (…)' begin none.
      name = /^type\s*\(/i.test(code.trim())
        ? undefined
        : /^\s*(?:,.*::|::)?\s*(\w+)\s*(?:\([^)]*\))?\s*$/.exec(rest)?.[1];
      if (/^\s*is\b/i.test(rest) || !/^\s*type\b/i.test(code)) name = undefined;
    }
    if (kind === "module") {
      const [, of, called] = /^\s*(procedure|function|subroutine)\s+(\w+)/i.exec(rest) ?? [];
      if (of) name = list && of.toLowerCase() === "procedure" ? undefined : called;
    }
    // A submodule is in the scope of its module, and of the submodule it is one of.
    const of = kind === "submodule" ? (/\(([^)]*)\)/.exec(code)?.[1]?.split(":") ?? []) : [];
    if (kind !== "" && (name !== undefined || kind === "interface"))
      open.push({ kind, names: [...of, name ?? ""].map((n) => n.trim().toLowerCase()) });
    return names();
  });
}

/** A type or a value as a program writes it, without the kinds that Flang adds. */
const written = (text: string) =>
  text
    .replace(/\b(?:INTEGER|REAL|COMPLEX|LOGICAL|UNSIGNED|TYPE|CLASS|CHARACTER)\b/g, (type) =>
      type.toLowerCase(),
    )
    .replace(/\b(integer|real|complex|logical)\(4\)/g, "$1")
    .replace(/(character\([^()]*(?:\([^()]*\))?[^()]*),1\)/g, "$1)")
    .replace(/__builtin_int\((.*?),kind=\d+\)/g, "$1")
    .replace(/(\d|'|"|\.)_\d+\b/g, "$1")
    .replace(/\[[\w()]+::/g, "[");

/** The parts of a list, not of the lists in it. */
function parts(list: string): string[] {
  const all = [""];
  let depth = 0;
  for (const c of list) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) all.push("");
    else all[all.length - 1] += c;
  }
  return all.filter((part) => part !== "").map((part) => part.trim());
}

/** What a declaration need not say. */
const UNSAID = /^(?:PUBLIC|PRIVATE|SAVE|EXTERNAL|MODULE|[A-Z][a-z]\w*)$/;
const LONGEST = 80;

/** Where Flang has a name from. */
export interface Place {
  name: string;
  range: Range;
}
export interface Declared {
  name: string;
  kind: Kind;
  text: string;
}

export class Scopes {
  readonly #all: Scope;
  readonly #paths: string[][];
  readonly #lines: string[];

  constructor(dump: string, text: string) {
    this.#all = read(dump);
    this.#paths = paths(text);
    this.#lines = text.split(/\r\n|\r|\n/);
  }

  /** The scopes that hold a line, the innermost first. */
  #around(line: number): Scope[] {
    const way: Scope[] = [this.#all];
    for (const name of this.#paths[line] ?? []) {
      const inner = way[0]?.scopes.findLast((s) => s.name === name);
      if (!inner) break;
      way.unshift(inner);
    }
    // A program without its first line has no name.
    if (way.length === 1) way.unshift(...this.#all.scopes.filter((s) => s.kind === "MainProgram"));
    return way;
  }

  /** The names of a scope, and those of its blocks, which the lines do not tell apart. */
  #symbols(scope: Scope): Symbol[] {
    const blocks = scope.scopes.filter((s) => s.name === "");
    return [...scope.symbols, ...blocks.flatMap((s) => this.#symbols(s))];
  }

  /** The symbol, and the scope that declares it: another one's if that is where it is from. */
  #found(symbol: Symbol, scope: Scope): [Symbol, Scope, module?: string] | undefined {
    const [, name, from] = /^Use from (\S+) in (\w+)/.exec(symbol.is) ?? [];
    if (from === undefined) return symbol.is.startsWith("HostAssoc") ? undefined : [symbol, scope];
    const module = [...this.#all.scopes, ...this.#all.scopes.flatMap((s) => s.scopes)].find(
      (s) => s.kind === "Module" && s.name === from,
    );
    const there = module?.symbols.find((s) => s.name === name);
    const found = there && module && this.#found(there, module);
    return found && [found[0], found[1], from];
  }

  /** The names that can be used at a line, an inner one instead of an outer one. */
  #visible(line: number): Map<string, [Symbol, Scope, module?: string]> {
    const all = new Map<string, [Symbol, Scope, module?: string]>();
    for (const scope of this.#around(line)) {
      if (scope.kind === "DerivedType") continue;
      for (const symbol of this.#symbols(scope)) {
        const found = all.has(symbol.name) ? undefined : this.#found(symbol, scope);
        if (found) all.set(symbol.name, found);
      }
    }
    return all;
  }

  /** The names of a type, with those of the type it extends. */
  #members(type: string, line: number): [Symbol, Scope][] {
    const at = this.#visible(line).get(type)?.[1];
    const scope = at?.scopes.find((s) => s.kind === "DerivedType" && s.name === type);
    if (!scope) return [];
    const parent = scope.symbols.find((s) => s.attributes.includes("ParentComp"));
    const own = scope.symbols
      .filter((s) => s !== parent && !s.is.startsWith("Generic"))
      .map((s): [Symbol, Scope] => [s, scope]);
    const inherited = parent ? this.#members(parent.name, line) : [];
    return [...own, ...inherited.filter(([s]) => !own.some(([o]) => o.name === s.name))];
  }

  /** What `path` (`grid`, `list%head`) names at a line. */
  #named(path: string[], line: number): [Symbol, Scope, module?: string] | undefined {
    const [first = "", ...components] = path.map((name) => name.toLowerCase());
    let found = this.#visible(line).get(first);
    // In a type's own lines, a component of it.
    const [inner] = this.#around(line);
    const own = inner?.kind === "DerivedType" && inner.symbols.find((s) => s.name === first);
    if (inner && own) found = [own, inner];
    for (const component of components) {
      const type = found && typeOf(found[0]);
      found = type ? this.#members(type, line).find(([s]) => s.name === component) : undefined;
    }
    return found;
  }

  /** How a name is declared; undefined for one that is not, or that Fortran has itself. */
  declaration(path: string[], line: number): string | undefined {
    const found = this.#named(path, line);
    if (!found) return undefined;
    const [symbol, scope, module] = found;
    const text = this.#text(symbol, scope);
    return text && module ? `${text}\n! from module ${module}` : text;
  }

  #text(symbol: Symbol, scope: Scope): string | undefined {
    const { name, is } = symbol;
    const said = symbol.attributes.filter((a) => !UNSAID.test(a)).map((a) => a.toLowerCase());
    const [what] = is.split(/[ :]/);
    if (what === "ObjectEntity" || what === "AssocEntity") {
      const [, type = "", shape, value] =
        /type: (.*?)(?: shape: (.*?))?(?: (?:init|expr):(.*))?$/.exec(is) ?? [];
      const extents =
        shape && parts(written(shape)).map((extent) => extent.replace(/^1:(?=.)/, ""));
      const initial = value && what === "ObjectEntity" ? written(value) : "";
      const shown = said.includes("parameter") && initial.length <= LONGEST ? ` = ${initial}` : "";
      const left = [written(type), ...said].join(", ");
      return `${left} :: ${name}${extents ? `(${extents.join(", ")})` : ""}${shown}`;
    }
    if (what === "Subprogram") {
      const [, , type, result, list = ""] =
        /^Subprogram(.*?)(?: result:(.*?) (\w+))? \((.*)\)(?: moduleInterface:.*)?$/.exec(is) ?? [];
      const given = parts(list).map((argument) => argument.replace(/^.* /, ""));
      const own = scope.scopes.find((s) => s.name === name)?.symbols ?? [];
      const lines = [...given, ...(result === undefined ? [] : [result])].flatMap((argument) => {
        const declared = own.find((s) => s.name === argument);
        const text = declared && this.#text(declared, scope);
        return text ? [`  ${text}`] : [];
      });
      const kind = type === undefined ? "subroutine" : "function";
      const prefix = said.filter((a) => /^(?:pure|elemental|recursive|impure)$/.test(a));
      const ends = result === undefined || result === name ? "" : ` result(${result})`;
      const head = [...prefix, kind, `${name}(${given.join(", ")})${ends}`].join(" ");
      return [head, ...lines, `end ${kind}`].join("\n");
    }
    if (what === "DerivedType") {
      const own = scope.scopes.find((s) => s.kind === "DerivedType" && s.name === name);
      const parent = own?.symbols.find((s) => s.attributes.includes("ParentComp"))?.name;
      const [, components = ""] = /components: (.*)$/.exec(is) ?? [];
      const order = components.split(",");
      const place = (s: Symbol) => (order.includes(s.name) ? order.indexOf(s.name) : order.length);
      const lines = (own?.symbols ?? [])
        .toSorted((a, b) => place(a) - place(b))
        .flatMap((s) => {
          const text = s.name === parent ? undefined : own && this.#text(s, own);
          return text ? [`  ${text}`] : [];
        });
      const head = ["type", ...said, ...(parent ? [`extends(${parent})`] : [])].join(", ");
      return [`${head} :: ${name}`, ...lines, "end type"].join("\n");
    }
    if (what === "ProcBinding") {
      const [, of = name] = /=> (\w+)/.exec(is) ?? [];
      const left = ["procedure", ...said].join(", ");
      return `${left} :: ${of === name ? name : `${name} => ${of}`}`;
    }
    if (what === "Generic") {
      const [, list = ""] = /procs: (.*)$/.exec(is) ?? [];
      const procedures = list.split(",").join(", ");
      return scope.kind === "DerivedType"
        ? `generic :: ${name} => ${procedures}`
        : `interface ${name}\n  procedure :: ${procedures}\nend interface`;
    }
    if (what === "ProcEntity" && !symbol.attributes.includes("INTRINSIC")) {
      const [, of = ""] = /^ProcEntity (.*?)(?: => .*)?$/.exec(is) ?? [];
      const left = [of === "" ? "external" : `procedure(${written(of)})`, ...said];
      return `${left.join(", ")} :: ${name}`;
    }
    if (what === "Namelist") return `namelist /${name}/${is.slice("Namelist:".length)}`;
    return undefined;
  }

  #declared(name: string, [symbol, scope]: [Symbol, Scope, module?: string]): Declared[] {
    const text = this.#text(symbol, scope);
    return text === undefined ? [] : [{ name, kind: kindOf(symbol), text }];
  }

  /** The names that can be used at a line; the ones a program can write. */
  at(line: number): Declared[] {
    return [...this.#visible(line)]
      .filter(([name]) => !name.includes("("))
      .flatMap(([name, found]) => this.#declared(name, found));
  }

  /** The components and bindings of what `path` names; none if not known. */
  members(path: string[], line: number): Declared[] {
    const found = this.#named(path, line);
    const type = found && typeOf(found[0]);
    return type ? this.#members(type, line).flatMap((m) => this.#declared(m[0].name, m)) : [];
  }

  /** Where a name is declared, of the places that Flang gives (`-fget-symbols-sources`). */
  definition(path: string[], line: number, places: readonly Place[]): Range | undefined {
    const [symbol, scope] = this.#named(path, line) ?? [];
    if (!symbol || !scope) return undefined;
    return places.find(({ name, range }) => {
      if (name !== symbol.name) return false;
      const [inner] = this.#around(range.start.line);
      // A procedure and a type begin on the line that names them.
      return inner === scope || (inner?.name === name && scope.scopes.includes(inner));
    })?.range;
  }

  /** Every place where a name is the one that `path` names at a line. */
  uses(path: string[], line: number): Range[] {
    const symbol = this.#named(path, line)?.[0];
    if (!symbol) return [];
    return this.#lines.flatMap((text, at) =>
      [...codeOf(text).matchAll(/[a-z]\w*/gi)].flatMap((word) => {
        if (word[0].toLowerCase() !== symbol.name) return [];
        const end: Position = { line: at, character: word.index + word[0].length };
        if (this.#named(pathAt(text, end.character), at)?.[0] !== symbol) return [];
        return [{ start: { line: at, character: word.index }, end }];
      }),
    );
  }
}

const typeOf = ({ is }: Symbol) => / type: (?:TYPE|CLASS)\((\w+)/.exec(is)?.[1];

function kindOf({ is }: Symbol): Kind {
  if (/^(?:Subprogram|Proc)/.test(is)) return "procedure";
  if (is.startsWith("DerivedType")) return "type";
  return is.startsWith("Generic") ? "interface" : "variable";
}

/** The names that lead to the end of a line's start, `list(i)%head`: `list`, `head`. */
export function pathAt(line: string, character: number): string[] {
  let code = codeOf(line).slice(0, character);
  // What is in brackets, the inner ones first.
  for (let i = 0; i < 9; i++) code = code.replace(/\([^()]*\)/g, (text) => " ".repeat(text.length));
  return /(?:[a-z]\w*\s*%\s*)*[a-z]\w*$/i.exec(code)?.[0].split(/\s*%\s*/) ?? [];
}
