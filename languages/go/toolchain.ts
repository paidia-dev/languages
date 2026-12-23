/**
 * Go's own compiler and linker, `cmd/compile` and `cmd/link` of the release built for its js port
 * (modules/languages/go.nix), run in this worker as `go build` and `go test` run them: a program's
 * files and the archives of the library, and of the modules a site added, in memory, a WebAssembly
 * module out.
 */
import { Files, type Stdio } from "./files.ts";
import { PROGRAM, TESTS } from "./check.ts";
import { fileHead } from "./imports.ts";
import { available, listLibraries } from "../libraries.ts";
import { unpack } from "../pack.ts";
import { programModule } from "../program-module.ts";
import {
  ADDED,
  type AddedImports,
  closure,
  importsOf,
  isPublic,
  type LibraryIndex,
  PACKS,
  packFile,
  ZONES,
} from "./library.ts";
import { MAIN } from "./messages.ts";
import { remembered } from "./packs.ts";
import { run } from "./process.ts";

/** What the compiler made of a program: what the linker needs, and what it wrote. */
export type Compiled =
  | {
      ok: true;
      output: string;
      files: Files;
      /** The archives for the linker, as its configuration names them. */
      archives: string;
      imports: Set<string>;
    }
  | { ok: false; output: string };

export interface Toolchain {
  /** Go's version, as `1.27.5`. */
  version: string;
  /** Go's table of time zones, `lib/time/zoneinfo.zip`. */
  zones: Uint8Array;
  /** The packages of the site's own libraries, for a message; empty without one. */
  there: string;
  /** Compiles a program of one file, with further flags of the compiler. */
  compile(text: string, flags: string[], signal: AbortSignal): Promise<Compiled>;
  /**
   * Compiles a program with the tests of its package and the `main` that runs them. The two are
   * packages of their own, so that the program may have a `main` or not.
   */
  compileTests(text: string, tests: string, main: string, signal: AbortSignal): Promise<Compiled>;
  /** Links a compiled program: the program, or what the linker wrote. */
  link(
    compiled: Compiled & { ok: true },
    signal: AbortSignal,
  ): Promise<{ ok: true; program: WebAssembly.Module } | { ok: false; output: string }>;
}

/** The library's package that takes the browser's events. */
const EVENTS = "syscall/js";

const ENVIRONMENT = { GOOS: "js", GOARCH: "wasm", TMPDIR: "/tmp" };

async function wasm(path: string): Promise<WebAssembly.Module> {
  return WebAssembly.compileStreaming(await fetch(path));
}

export async function loadToolchain(): Promise<Toolchain> {
  const [compiler, linker, index, libraries] = await Promise.all([
    wasm("compile.wasm"),
    wasm("link.wasm"),
    fetch("library.json").then((r) => r.json() as Promise<LibraryIndex>),
    listLibraries(),
  ]);
  await Promise.all(
    libraries.map(async ({ files }) => {
      const file = (end: string) => files.find((path) => path.endsWith(end)) ?? "";
      const imported = (await (await fetch(file(ADDED.imports))).json()) as AddedImports;
      for (const [path, imports] of Object.entries(imported))
        index.packages[path] = { pack: file(ADDED.run), imports };
    }),
  );

  // A pack that did not come is fetched again by the next program that needs it.
  const load = remembered((name) =>
    fetch(name)
      .then((r) => r.arrayBuffer())
      .then((bytes) => unpack(new Uint8Array(bytes))),
  );
  const zones = (await load(packFile(PACKS[0]?.name ?? ""))).get(ZONES);
  if (zones === undefined) throw new Error(`library: no ${ZONES}`);

  /** Runs a tool; its exit code and what it wrote. */
  const tool = async (
    module: WebAssembly.Module,
    argv: string[],
    files: Files,
    signal: AbortSignal,
  ) => {
    let output = "";
    const decoder = new TextDecoder();
    const stdio: Stdio = {
      read: async () => new Uint8Array(0),
      write: (_, bytes) => {
        output += decoder.decode(bytes, { stream: true });
      },
    };
    const env = ENVIRONMENT;
    const cwd = "/program";
    const ended = await run({ module, argv, env, files, cwd, stdio, alone: true, signal });
    return { code: ended.code, output: output + (ended.asleep ?? "") };
  };

  const language = /^\d+\.\d+/.exec(index.version)?.[0] ?? "";
  const config = (paths: string[]) =>
    paths.map((path) => `packagefile ${path}=/library/${path}.a\n`).join("");

  /** The files of a compilation: the archives of what `texts` import, and of what those need. */
  const prepare = async (texts: string[]) => {
    const imports = importsOf(index, texts);
    // The linker takes the runtime with every program, and through EVENTS the runtime hears that
    // no event will come (./process.ts, `alone`).
    const packages = [...closure(index, ["runtime", EVENTS, ...imports])];
    const files = new Files();
    files.makeDirectory("/tmp");
    const names = [...new Set(packages.map((path) => index.packages[path]?.pack ?? ""))];
    const packs = await Promise.all(names.map(load));
    for (const path of packages) {
      const archive = packs.map((pack) => pack.get(path)).find((bytes) => bytes);
      if (archive === undefined) throw new Error(`library: no archive of ${path}`);
      files.write(`/library/${path}.a`, archive);
    }
    files.write("/build/compile.cfg", config(packages.filter(isPublic)));
    return { files, imports, archives: config(packages) };
  };

  /** Compiles files of `/program` as the package `path`, to `/build/<path>.a`. */
  const compilePackage = (
    files: Files,
    path: string,
    sources: string[],
    flags: string[],
    signal: AbortSignal,
  ) =>
    tool(
      compiler,
      [
        ...["compile", "-o", `/build/${path}.a`, "-p", path, `-lang=go${language}`, "-complete"],
        ...["-dwarf=false", "-pack", "-trimpath", "/program=>.", ...flags],
        ...["-importcfg", "/build/compile.cfg", ...sources.map((name) => `./${name}`)],
      ],
      files,
      signal,
    );
  /** A file of the package `name` that takes the browser's events. */
  const events = (name: string) => `package ${name}\n\nimport _ "${EVENTS}"\n`;

  return {
    version: index.version,
    zones,
    there: available(libraries),

    async compile(text, flags, signal) {
      const { files, imports, archives } = await prepare([text]);
      files.write(`/program/${MAIN}`, text);
      files.write("/program/events.go", events(fileHead(text).name || "main"));
      const sources = [MAIN, "events.go"];
      const { code, output } = await compilePackage(files, "main", sources, flags, signal);
      return code === 0 ? { ok: true, output, files, archives, imports } : { ok: false, output };
    },

    async compileTests(text, tests, main, signal) {
      const { files, imports, archives } = await prepare([text, tests, main]);
      files.write(`/program/${MAIN}`, text);
      files.write(`/program/${TESTS}`, tests);
      files.write("/program/run.go", main);
      files.write("/program/events.go", events("main"));
      const program = await compilePackage(files, PROGRAM, [MAIN, TESTS], [], signal);
      if (program.code !== 0) return { ok: false, output: program.output };
      const own = `packagefile ${PROGRAM}=/build/${PROGRAM}.a\n`;
      files.write("/build/compile.cfg", archives + own);
      const sources = ["run.go", "events.go"];
      const { code, output } = await compilePackage(files, "main", sources, [], signal);
      if (code !== 0) return { ok: false, output };
      return { ok: true, output, files, archives: archives + own, imports };
    },

    async link({ files, archives }, signal) {
      files.write("/build/link.cfg", archives);
      const { code, output } = await tool(
        linker,
        [
          ...["link", "-o", "/build/main.wasm", "-importcfg", "/build/link.cfg", "-s", "-w"],
          ...["-buildmode=exe", "/build/main.a"],
        ],
        files,
        signal,
      );
      const program = files.read("/build/main.wasm");
      if (code !== 0 || program === undefined) return { ok: false, output };
      return { ok: true, program: programModule(program) };
    },
  };
}
