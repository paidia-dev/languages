/**
 * Bundles a site's npm packages and modules of its own for the JavaScript and TypeScript packages
 * (docs/plan.md L61), when the package is built:
 *
 *   node languages/javascript/libraries.ts <given.json> <out-dir>
 *
 * - **An npm library** is a directory with a `node_modules`, installed from its lock
 *   (modules/languages/_npm-libraries.nix). A program can import its `dependencies` by name, or,
 *   with `imports`, what that lists (`preact/hooks`).
 * - **A source** `mine` is a `.ts` or `.js` file, imported as `mine`, or a directory: its `index`
 *   is `mine`, its `html.ts` is `mine/html`. It may import the packages and the other sources.
 *   TypeScript 6 checks it as the editor checks a program, strictly, and writes its declarations.
 *
 * For each, `libraries/<name>.run.json` holds the chunks that Vite makes of all of them together
 * (./library.ts), so that what two libraries share is there once, and `libraries/<name>.types.pack`
 * the declarations with the package.json files that lead to them.
 *
 * What stops the build: an import that is not there, a module of Node.js's own, a type error in a
 * source and, for TypeScript, a package without types. Whether a package needs a network when it
 * runs is not seen here: its request fails in the page.
 */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative } from "node:path";
import process from "node:process";
import ts from "typescript";
import { build, type Plugin, type Rolldown } from "vite";
import { buildLibraries, type Given, type Made, named, Refused } from "../libraries-build.ts";
import { type Licence, licenceIn, together } from "../licences.ts";
import { pack } from "../pack.ts";
import { ENVIRONMENT } from "./environment.ts";
import { type Code, DYNAMIC, IMPORT } from "./library.ts";

/** What modules/languages/_npm-libraries.nix writes of an entry of `libraries`. */
type Npm = Given["libraries"][number] & { imports?: string[] };

interface PackageJson {
  name?: string;
  version?: string;
  /** An SPDX expression; in old packages an object, or a list of them. */
  license?: string | { type: string };
  licenses?: { type: string }[];
  dependencies?: Record<string, string>;
  /** What a browser gets instead of a module; `false` is nothing. */
  browser?: string | Record<string, string | false>;
}

const work = mkdtempSync(join(tmpdir(), "libraries-"));
const modules = join(work, "node_modules");
const sources = join(work, "sources");
const entries = join(work, "entries");

const readPackage = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as PackageJson;

/** The licence of the package in `dir`. */
function licenceOf(dir: string): Licence {
  const { license, licenses } = readPackage(dir);
  const names = [license ?? licenses ?? []].flat().map((l) => (typeof l === "string" ? l : l.type));
  return licenceIn(dir, names.length > 0 ? names.join(" OR ") : undefined);
}

/** The package that `import "<specifier>"` names. */
const packageOf = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

/** The npm package a file is in, if it is in one. */
const ownerOf = (path: string) => {
  const inside = path.split("node_modules/").at(-1);
  return inside === undefined || inside === path ? undefined : packageOf(inside);
};

/** The directory of the npm package a file is in, if it is in one. */
const homeOf = (path: string) => {
  const name = ownerOf(path);
  return name && path.slice(0, path.lastIndexOf("node_modules/") + "node_modules/".length) + name;
};

/** Links every package of the installed directories into one; what a program can import of each. */
function install(libraries: readonly Npm[]): Map<string, string[]> {
  const wanted = new Map<string, string[]>();
  mkdirSync(modules, { recursive: true });
  for (const { path, imports } of libraries) {
    const from = join(path, "node_modules");
    const names = readdirSync(from).flatMap((name) =>
      name.startsWith("@")
        ? readdirSync(join(from, name)).map((n) => `${name}/${n}`)
        : name.startsWith(".")
          ? []
          : [name],
    );
    for (const name of names) {
      const to = join(modules, name);
      if (existsSync(to)) {
        const [a, b] = [to, join(from, name)].map((dir) => readPackage(dir).version);
        if (a !== b)
          throw new Refused(
            name,
            `it is there twice, as ${a} and as ${b}: one lock file gives one`,
          );
        continue;
      }
      mkdirSync(dirname(to), { recursive: true });
      symlinkSync(join(from, name), to);
    }
    const dependencies = Object.keys(readPackage(path).dependencies ?? {});
    for (const specifier of imports ?? dependencies.filter((name) => !name.startsWith("@types/"))) {
      const name = packageOf(specifier);
      const list = wanted.get(name) ?? [];
      if (!list.includes(specifier)) list.push(specifier);
      wanted.set(name, list);
    }
  }
  return wanted;
}

/** The files of a source, copied to where they are checked and bundled, by what imports each. */
function copy({ name, path }: Given["sources"][number]): Map<string, string> {
  if (path === undefined) throw new Error(`${name} has no path`);
  const found = new Map<string, string>();
  if (existsSync(join(modules, name)))
    throw new Refused(name, `an npm package of the site's libraries is called ${name} too`);
  const add = (module: string, file: string) => {
    if (found.has(module)) throw new Refused(name, `two files make the module ${module}`);
    found.set(module, file);
  };
  const isModule = (file: string) => /\.[jt]s$/.test(file) && !/\.d\.ts$/.test(file);
  const to = join(sources, name);
  mkdirSync(to, { recursive: true });
  if (statSync(path).isDirectory()) {
    cpSync(path, to, { recursive: true, dereference: true, mode: 0 });
    for (const file of readdirSync(to, { recursive: true, encoding: "utf8" }).sort())
      if (isModule(file)) {
        const stem = file.slice(0, -3);
        add(stem === "index" ? name : `${name}/${stem.replace(/\/index$/, "")}`, join(to, file));
      }
  } else {
    if (!isModule(path)) throw new Refused(name, "a module of its own is a .ts or a .js file");
    const file = join(to, `index${extname(path)}`);
    writeFileSync(file, readFileSync(path));
    add(name, file);
  }
  if (found.size === 0) throw new Refused(name, "it holds no .ts or .js file");
  return found;
}

const OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  lib: ["lib.esnext.d.ts"],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  moduleDetection: ts.ModuleDetectionKind.Force,
  allowImportingTsExtensions: true,
  preserveSymlinks: true,
  allowJs: true,
  strict: true,
  skipLibCheck: true,
  types: [],
};

/**
 * Checks the sources and writes their declarations as the package `<name>` of node_modules, where
 * the editor finds them as it finds an npm package's.
 */
function declare(own: ReadonlyMap<string, Map<string, string>>) {
  const environment = join(work, "environment.d.ts");
  writeFileSync(environment, ENVIRONMENT);
  const files = [...own.values()].flatMap((found) => [...found]);
  const program = ts.createProgram([environment, ...files.map(([, file]) => file)], {
    ...OPTIONS,
    declaration: true,
    emitDeclarationOnly: true,
    rootDir: sources,
    outDir: modules,
    paths: Object.fromEntries(files.map(([module, file]) => [module, [file]])),
  });
  const errors = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file === undefined || d.file.fileName.startsWith(sources));
  for (const { file, start, messageText } of errors) {
    const text = ts.flattenDiagnosticMessageText(messageText, "\n");
    if (file === undefined) throw new Error(text);
    const [name = "", ...path] = relative(sources, file.fileName).split("/");
    const { line, character } = file.getLineAndCharacterOfPosition(start ?? 0);
    throw new Refused(name, `${path.join("/")}:${line + 1}:${character + 1}: ${text}`);
  }
  program.emit();
  for (const [name, found] of own) {
    const exported = [...found].map(([module, file]) => [
      `.${module.slice(name.length)}`,
      { types: `./${relative(join(sources, name), file).replace(/\.[jt]s$/, ".d.ts")}` },
    ]);
    writeFileSync(
      join(modules, name, "package.json"),
      JSON.stringify({ name, exports: Object.fromEntries(exported) }),
    );
  }
}

/** What leads TypeScript to a package's declarations. */
const LEADS = ["name", "version", "type", "main", "types", "typings", "typesVersions", "exports"];

/** The files TypeScript reads to know the modules in `specifiers`, by their paths from the root. */
function declarations(specifiers: readonly string[], typed: boolean): Map<string, string> {
  const main = join(work, "main.ts");
  writeFileSync(
    main,
    specifiers.map((s, n) => `import * as _${n} from ${JSON.stringify(s)};\n`).join(""),
  );
  const read = new Map<string, string>();
  const options = { ...OPTIONS, allowJs: false };
  const host = ts.createCompilerHost(options);
  const { readFile } = host;
  host.readFile = (path) => {
    const text = readFile(path);
    if (text !== undefined && path.startsWith(`${modules}/`) && path.endsWith("/package.json")) {
      const parts = Object.entries(JSON.parse(text) as object).filter(([k]) => LEADS.includes(k));
      read.set(path.slice(work.length), JSON.stringify(Object.fromEntries(parts)));
    }
    return text;
  };
  const program = ts.createProgram([main], options, host);
  for (const { start } of program.getSemanticDiagnostics(program.getSourceFile(main))) {
    const line = program.getSourceFile(main)?.getLineAndCharacterOfPosition(start ?? 0).line ?? 0;
    const specifier = specifiers[line] ?? "";
    if (typed)
      throw new Refused(
        specifier,
        `it has no types: add @types/${packageOf(specifier).replace(/^@(.*)\//, "$1__")} to its package.json, if there is one`,
      );
    console.log(`${specifier} has no types: the editor knows its name alone`);
  }
  for (const file of program.getSourceFiles())
    if (file.fileName.startsWith(`${modules}/`))
      read.set(file.fileName.slice(work.length), file.text);
  return read;
}

const EMPTY = "__vite-browser-external";

/** Whether the package a file is in says that it does without a module in a browser. */
function without(file: string, id: string): boolean {
  const home = homeOf(file);
  if (home === undefined) return false;
  const { browser } = readPackage(home);
  return typeof browser === "object" && browser[id] === false;
}

/** Bundles `inputs`, modules by the names of their chunks; `own` finds the sources by name. */
async function bundle(inputs: Record<string, string>, own: ReadonlyMap<string, string>) {
  let refusal: Refused | undefined;
  // What first imported each module, to say which library needs one that has to be refused.
  const importers = new Map<string, string>();
  const libraryOf = (file: string) => {
    const path = relative(sources, file);
    return path.startsWith("..") ? ownerOf(file) : path.split("/")[0];
  };
  const refuse = (file: string, reason: string) => {
    const name = libraryOf(file) ?? file;
    let from: string | undefined = file;
    while (from !== undefined && libraryOf(from) === name) from = importers.get(from);
    const neededBy = from === undefined ? undefined : libraryOf(from);
    refusal ??= new Refused(named({ name, ...(neededBy ? { neededBy } : {}) }), reason);
    return refusal;
  };
  const commonJs = new Set<string>();
  const plugin: Plugin = {
    name: "paidia-libraries",
    enforce: "pre",
    async resolveId(id, importer, options) {
      const found =
        own.get(id) ?? (await this.resolve(id, importer, { ...options, skipSelf: true }));
      const file = typeof found === "string" ? found : found?.id;
      if (importer === undefined && file === undefined) {
        refusal = new Refused(
          packageOf(id),
          `there is no ${id} in the node_modules of its lock file`,
        );
        throw refusal;
      }
      if (importer === undefined || importer.startsWith(entries)) return found;
      const place = relative(work, importer).replace(/^(sources|node_modules)\//, "");
      // Vite has an empty module for what only Node.js has, and so for what a package says that a
      // browser goes without.
      if (isBuiltin(id) && (id.startsWith("node:") || file === EMPTY) && !without(importer, id))
        throw refuse(importer, `it needs Node.js's own module ${id} (${place})`);
      // A `require` may be in a `try`, for a package that need not be there.
      if (file === undefined && options.kind !== "require-call")
        throw refuse(importer, `it imports ${id} (${place}), which is not among the libraries`);
      if (file !== undefined && !importers.has(file)) importers.set(file, importer);
      return found;
    },
    moduleParsed({ id, inputFormat }) {
      if (inputFormat === "cjs") commonJs.add(id);
    },
  };
  const built = await build({
    root: work,
    configFile: false,
    logLevel: "silent",
    // Packages choose their production build by this name, which a page does not have.
    define: { "process.env.NODE_ENV": '"production"' },
    resolve: { preserveSymlinks: true },
    plugins: [plugin],
    build: {
      write: false,
      minify: false,
      target: "es2023",
      lib: { entry: entries, formats: ["es"] },
      rolldownOptions: {
        input: inputs,
        preserveEntrySignatures: "strict",
        output: {
          entryFileNames: "paidia-[name].js",
          chunkFileNames: "paidia-[name]-[hash].js",
          // Names stay: a program can print a function's or a class's.
          minify: { compress: true, mangle: false, codegen: { removeWhitespace: true } },
        },
      },
    },
  }).catch((error: unknown) => {
    throw refusal ?? error;
  });
  const chunks = (built as Rolldown.RolldownOutput[])
    .flatMap((result) => result.output)
    .filter((output): output is Rolldown.OutputChunk => output.type === "chunk");
  return { chunks, commonJs };
}

/** The names a CommonJS module exports, which it has only when it runs. */
function namesOf(specifier: string): string[] {
  try {
    const names = execFileSync(
      process.execPath,
      ["-p", `JSON.stringify(Object.keys(require(${JSON.stringify(specifier)})))`],
      { cwd: work, encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "ignore"] },
    );
    return (JSON.parse(names) as string[]).filter(
      (name) => name !== "default" && /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(name),
    );
  } catch {
    // It does not run in Node.js: a program has its default export.
    return [];
  }
}

/** An ES module that exports what a CommonJS one does. */
function wrapper(specifier: string, n: number): string {
  const file = join(entries, `${n}.js`);
  const names = namesOf(specifier);
  writeFileSync(
    file,
    `import * as all from ${JSON.stringify(specifier)};
export default all.default;
const { ${names.map((name, i) => `${name}: _${i}`).join(", ")} } = all;
export { ${names.map((name, i) => `_${i} as ${name}`).join(", ")} };
`,
  );
  return file;
}

await buildLibraries(async ({ language, libraries, sources: given }) => {
  const wanted = install(libraries);
  mkdirSync(entries);
  const own = new Map(given.map((source) => [source.name, copy(source)]));
  if (own.size > 0) declare(own);
  const files = new Map([...own.values()].flatMap((found) => [...found]));
  const made = [...wanted, ...[...own].map(([name, found]) => [name, [...found.keys()]] as const)];

  const specifiers = made.flatMap(([, list]) => list);
  const inputs = specifiers.map((specifier) => files.get(specifier) ?? specifier);
  const byNumber = () => Object.fromEntries(inputs.map((input, n) => [String(n), input]));
  let { chunks, commonJs } = await bundle(byNumber(), files);
  const entry = (n: number) => chunks.find((c) => c.isEntry && c.name === String(n));
  const wrapped = inputs.flatMap((_, n) =>
    commonJs.has(entry(n)?.facadeModuleId ?? "") ? [n] : [],
  );
  if (wrapped.length > 0) {
    for (const n of wrapped) inputs[n] = wrapper(specifiers[n] ?? "", n);
    ({ chunks, commonJs } = await bundle(byNumber(), files));
  }

  // Each library has the chunks that the ones before it did not need.
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const placed = new Set<string>();
  const place = (code: Code, name: string, homes: Set<string>) => {
    const chunk = byName.get(name);
    if (chunk === undefined || placed.has(name)) return;
    placed.add(name);
    for (const id of chunk.moduleIds) {
      const home = id.startsWith("\0") ? undefined : homeOf(id.replace(/\?.*/, ""));
      if (home !== undefined) homes.add(home);
    }
    code.chunks[name] = chunk.code.replace(DYNAMIC, `${IMPORT}($1$2$1`);
    for (const next of [...chunk.imports, ...chunk.dynamicImports]) place(code, next, homes);
  };
  // The declarations of a package that only another needs, or of `@types/<name>`, go with the
  // library they are for if there is one, and else with the first.
  const types = made.map((): [string, Uint8Array][] => []);
  for (const [path, text] of declarations(specifiers, language === "typescript")) {
    const owner = ownerOf(path)?.replace(/^@types\/(?:(.+)__)?/, (_, scope) =>
      scope === undefined ? "" : `@${scope}/`,
    );
    const at = made.findIndex(([name]) => name === owner);
    types[Math.max(at, 0)]?.push([path, Buffer.from(text)]);
  }
  return made.map(([name, list], n): Made => {
    const code: Code = { entries: {}, chunks: {} };
    // Every package whose code or declarations are in the library's files, the library itself first.
    const homes = new Set(own.has(name) ? [] : [join(modules, name)]);
    for (const specifier of list) {
      const { fileName } = entry(specifiers.indexOf(specifier)) as Rolldown.OutputChunk;
      code.entries[specifier] = fileName;
      place(code, fileName, homes);
    }
    for (const [path] of types[n] ?? []) {
      const home = homeOf(path);
      if (home !== undefined && !own.has(ownerOf(path) ?? "")) homes.add(join(work, home));
    }
    const licences = [...homes].map((dir) => {
      const { name, version } = readPackage(dir);
      return { of: `${name} ${version}`, licence: licenceOf(dir) };
    });
    return {
      name,
      version: own.has(name) ? undefined : readPackage(join(modules, name)).version,
      modules: [...list],
      licence: licences.length > 0 ? together(licences) : undefined,
      files: { ".run.json": JSON.stringify(code), ".types.pack": pack(types[n] ?? []) },
    };
  });
});
