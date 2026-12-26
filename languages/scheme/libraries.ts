/**
 * Makes the site's libraries for the Scheme package (docs/plan.md L61, L62): R7RS libraries, the
 * `.sld` files of a package or of the site's own with what they include. Each is loaded once by the
 * package's own Chibi, so one that this Chibi cannot load stops the build. Run by
 * modules/languages/scheme.nix:
 *
 *   node languages/scheme/libraries.ts <given.json> <out-dir> <chibi-wasm-dir> <lib.json>
 *
 * What a library is called stands in its `define-library`, and Chibi looks for it by that name, so a
 * file goes where its name says, wherever its author has it.
 */
import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path/posix";
import { runInThisContext } from "node:vm";
import {
  buildLibraries,
  type Given,
  type Made,
  licenceOf,
  named,
  readText,
  Refused,
} from "../libraries-build.ts";
import { type Chibi, startChibi } from "./chibi.ts";
import type { SchemeLibrary } from "./library.ts";
import { definitions, headOf } from "./program.ts";
import { type Datum, Lines, type List, read } from "./reader.ts";
import { type Standard, standard } from "./standard.ts";

/** What nixpkgs puts before the name of each of Akku's packages. */
const AKKU = /\bakku-(?!r7rs)/g;

/** An R7RS library: `(greeting polite)`. */
interface Module {
  name: string;
  /** Its parts, `["greeting", "polite"]`. */
  parts: string[];
  /** Its own file and those it includes, by the path where Chibi looks for each. */
  files: Map<string, string>;
}

const text = (of: string, { start, end }: Datum) => of.slice(start, end);

/** The names of the libraries that `source` defines, each as its parts. */
const defined = (source: string): string[][] =>
  read(source).forms.flatMap((form) => {
    const name = headOf(form) === "define-library" ? (form as List).items[1] : undefined;
    return name?.type === "list" ? [name.items.map((part) => text(source, part))] : [];
  });

/** The files that `source` includes, by the names it writes. */
function includes(source: string): string[] {
  const found: string[] = [];
  const visit = (datum: Datum) => {
    if (datum.type !== "list") return;
    if (/^include(-ci|-library-declarations)?$/.test(headOf(datum) ?? ""))
      for (const item of datum.items)
        if (item.type === "string") found.push(text(source, item).slice(1, -1));
    datum.items.forEach(visit);
  };
  read(source).forms.forEach(visit);
  return found;
}

/** The library `parts` in the file `path`, with what that includes. */
function moduleOf(library: string, parts: string[], path: string): Module {
  const place = `${parts.join("/")}.sld`;
  const files = new Map<string, string>();
  const add = (at: string, from: string) => {
    if (files.has(at)) return;
    const source = readText(library, from);
    files.set(at, source);
    for (const name of includes(source)) {
      const file = join(dirname(path), name);
      const to = normalize(join(dirname(place), name));
      // One that is not there may be another Scheme's: Chibi says it if it is wanted here.
      if (!to.startsWith("..") && existsSync(file)) add(to, file);
    }
  };
  add(place, path);
  return { name: `(${parts.join(" ")})`, parts, files };
}

/** Whether a file is a test of a library and not one that a program imports. */
const isTest = (path: string) => /(^|\/)tests?\/|(^|[-/])tests?\.sld$/.test(path);

/** The libraries in a directory, or in one file. */
function modulesIn(library: string, path: string): Module[] {
  const paths = statSync(path).isDirectory()
    ? globSync("**/*.sld", { cwd: path })
        .filter((file) => !isTest(file))
        .sort()
        .map((file) => join(path, file))
    : [path];
  const found = new Map<string, Module & { path: string }>();
  for (const file of paths)
    for (const parts of defined(readText(library, file))) {
      const module = moduleOf(library, parts, file);
      const other = found.get(module.name);
      // Of several, as for several Schemes, the one that lies where its name says.
      const inPlace = (at: string) => at.endsWith(`/${parts.join("/")}.sld`);
      if (other !== undefined && inPlace(file) === inPlace(other.path))
        throw new Refused(
          library,
          `${basename(other.path)} and ${basename(file)} both define ${module.name}`,
        );
      if (other === undefined || inPlace(file)) found.set(module.name, { ...module, path: file });
    }
  return [...found.values()];
}

/** The comment that ends on the line above `line` (0-based) of `lines`. */
function commentAbove(lines: readonly string[], line: number): string {
  const found: string[] = [];
  for (let i = line - 1; i >= 0; i--) {
    const comment = /^\s*;+>?\s?(.*?)\s*$/.exec(lines[i] ?? "");
    if (!comment) break;
    found.unshift(comment[1] ?? "");
  }
  return found.join(" ").trim();
}

/** How `files` define each name: `(hello name)` with the comment above it. */
function described(files: Iterable<string>): Map<string, [signature: string, summary: string]> {
  const found = new Map<string, [string, string]>();
  for (const source of files) {
    const lines = source.split("\n");
    const places = new Lines(source);
    const visit = (form: Datum) => {
      const head = headOf(form);
      const items = form.type === "list" ? form.items : [];
      if (head === "define-library" || head === "begin") return items.forEach(visit);
      const summary = () => commentAbove(lines, places.position(form.start).line);
      const [, target, value] = items;
      if (head === "define-syntax" && target?.type === "atom")
        found.set(target.text, [target.text, summary()]);
      for (const { atom, pattern } of definitions(form)) {
        const formals = headOf(value ?? form) === "lambda" ? (value as List).items[1] : undefined;
        const signature = pattern
          ? text(source, pattern)
          : formals?.type === "list"
            ? `(${[atom.text, ...formals.items.map((item) => text(source, item))].join(" ")})`
            : atom.text;
        found.set(atom.text, [signature.replace(/\s+/g, " "), summary()]);
      }
    };
    read(source).forms.forEach(visit);
  }
  return found;
}

/** Prints of each export of a library its name, the name it has inside, and what it is. */
const TELL = (name: string) => `
(let* ((module (load-module '${name}))
       (env (module-env module)))
  (for-each
   (lambda (export)
     (let* ((outer (if (pair? export) (car export) export))
            (inner (if (pair? export) (cdr export) export))
            (cell (env-cell env inner))
            (value (and cell (cdr cell))))
       (for-each display
                 (list outer #\\tab inner #\\tab
                       (cond ((not cell) "nothing")
                             ((procedure? value) "procedure")
                             ((or (macro? value) (core? value)) "syntax")
                             (else "constant"))
                       #\\newline))))
   (module-exports module)))`;

/**
 * Loads `module` as a program does and reads what it exports; an error is the reason against it.
 * A name that nothing defines is Chibi's warning, as only a call that comes to it fails: it stops
 * the site's own code, and the log says it of a published library.
 */
function load(chibi: Chibi, { name, files }: Module, published: boolean): Standard[] {
  const said = { stdout: "", stderr: "" };
  chibi.onPrint((stream, text) => {
    said[stream] += text;
  });
  const { error } = chibi.eval("main.scm", 1, `(import ${name})`);
  if (error !== undefined) throw new Error(error);
  for (const [warning] of said.stderr.matchAll(/reference to undefined variable: .*/g)) {
    if (!published) throw new Error(warning);
    console.log(`scheme: ${name}: ${warning}`);
  }
  chibi.call("r");
  chibi.eval("main.scm", 1, "(import (meta) (chibi) (chibi ast))");
  said.stdout = "";
  const told = chibi.eval("main.scm", 1, TELL(name));
  if (told.error !== undefined) throw new Error(told.error);
  const known = described(files.values());
  return said.stdout
    .split("\n")
    .filter(Boolean)
    .flatMap((line): Standard[] => {
      const [outer = "", inner = "", kind = "constant"] = line.split("\t");
      if (kind === "nothing") throw new Error(`it exports ${inner}, which it does not define`);
      const own = known.get(inner);
      // A name of R7RS that it passes on is described already.
      if (own === undefined && standard(outer, "")) return [];
      const [signature, description] = own ?? [outer, ""];
      return [
        {
          name: outer,
          signature: signature.replace(inner, () => outer),
          description,
          library: name,
          kind: kind as Standard["kind"],
        },
      ];
    });
}

if (import.meta.main)
  await buildLibraries(async ({ libraries, sources }: Given, [wasm, own]) => {
    if (!wasm || !own)
      throw new Error("usage: libraries.ts <given.json> <out-dir> <chibi-wasm-dir> <lib.json>");
    const theirs = JSON.parse(readFileSync(own, "utf8")) as Record<string, string>;

    const all = [
      ...libraries.flatMap((library) => {
        const name = named(library).replaceAll(AKKU, "");
        const modules = modulesIn(name, library.path);
        const news = modules.filter(({ parts }) => !(`${parts.join("/")}.sld` in theirs));
        // What another needs may be there already: Chibi has the SRFIs and its own libraries.
        if (news.length === 0 && library.neededBy !== undefined) return [];
        if (modules.length === 0)
          throw new Refused(name, "it has no .sld file, which defines an R7RS library");
        if (news.length === 0)
          throw new Refused(name, `Chibi has ${modules.map((m) => m.name).join(", ")} of its own`);
        const called = library.name.replaceAll(AKKU, "");
        return [{ library, called, name, modules: news, licence: licenceOf(library) }];
      }),
      ...sources.map((source) => {
        const { name, path = "" } = source;
        const modules = modulesIn(name, path);
        if (modules.length === 0)
          throw new Refused(name, "it has no .sld file, which defines an R7RS library");
        for (const module of modules) {
          if (module.parts[0] !== name)
            throw new Refused(
              name,
              `it defines ${module.name}, and the names of its libraries start with its own: (${name} …)`,
            );
          if (`${module.parts.join("/")}.sld` in theirs)
            throw new Refused(name, `Chibi has ${module.name} of its own`);
        }
        const library = { version: undefined };
        return { library, called: name, name, modules, licence: undefined };
      }),
    ];

    const files: Record<string, string> = {};
    for (const { name, modules } of all)
      for (const module of modules)
        for (const [path, source] of module.files) {
          if (path in theirs || (path in files && files[path] !== source))
            throw new Refused(name, `there is another file ${path}, where Chibi looks for its own`);
          files[path] = source;
        }

    // The world of a worker, as much of it as Emscripten's loader asks for.
    Object.assign(globalThis, {
      process: undefined,
      self: globalThis,
      location: new URL("blob:null/worker"),
      fetch: async (path: string) =>
        new Response(readFileSync(path === "lib.json" ? own : join(wasm, path))),
      importScripts: (path: string) =>
        runInThisContext(readFileSync(join(wasm, path), "utf8"), { filename: path }),
    });
    const driver = readFileSync(join(import.meta.dirname, "driver.scm"), "utf8");

    return Promise.all(
      all.map(async ({ library, called, name, modules, licence }): Promise<Made> => {
        const names: Standard[] = [];
        for (const module of modules) {
          const chibi = await startChibi(driver, files);
          try {
            names.push(...load(chibi, module, licence !== undefined));
          } catch (error) {
            const { message } = error as Error;
            const [, c] = /couldn't find include: "(.*)\.\w+"/.exec(message) ?? [];
            const shared = [...module.files.values()].some((f) => /\(include-shared/.test(f));
            throw new Refused(
              name,
              shared && c !== undefined
                ? `it has a C part (${c}), which the Chibi of a page cannot load`
                : `its ${module.name} does not load: ${message}`,
            );
          }
        }
        const made: SchemeLibrary = {
          files: Object.fromEntries(modules.flatMap((module) => [...module.files])),
          names,
        };
        return {
          // A source without a package has no name but its place: its first library's will do.
          name: called.startsWith("/") ? (modules[0]?.name ?? called) : called,
          version: library.version,
          modules: modules.map((module) => module.name),
          files: { ".json": JSON.stringify(made) },
          licence,
        };
      }),
    );
  });
