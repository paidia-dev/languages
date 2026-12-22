/**
 * Go's own compiler and linker, `cmd/compile` and `cmd/link` of the release built for its js port
 * (modules/languages/go.nix), run in this worker as `go build` runs them: a program's files and
 * the archives of the library, and of the modules a site added, in memory, a WebAssembly module
 * out.
 */
import { Files, type Stdio } from "./files.ts";
import { fileHead } from "./imports.ts";
import { available, listLibraries } from "../libraries.ts";
import { unpack } from "../pack.ts";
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
import { run } from "./process.ts";

/** What the compiler made of a program: what the linker needs, and what it wrote. */
export type Compiled =
  | { ok: true; output: string; files: Files; packages: string[]; imports: Set<string> }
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

  const packs = new Map<string, Promise<Map<string, Uint8Array>>>();
  const load = (name: string) => {
    let pack = packs.get(name);
    if (pack === undefined) {
      pack = fetch(name)
        .then((r) => r.arrayBuffer())
        .then((bytes) => unpack(new Uint8Array(bytes)));
      packs.set(name, pack);
    }
    return pack;
  };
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

  return {
    version: index.version,
    zones,
    there: available(libraries),

    async compile(text, flags, signal) {
      const imports = importsOf(index, [text]);
      // The linker takes the runtime with every program, and through EVENTS the runtime hears that
      // no event will come (./process.ts, `alone`).
      const packages = [...closure(index, ["runtime", EVENTS, ...imports])];
      const files = new Files();
      files.makeDirectory("/tmp");
      const names = [...new Set(packages.map((path) => index.packages[path]?.pack ?? ""))];
      const archives = await Promise.all(names.map(load));
      for (const path of packages) {
        const archive = archives.map((pack) => pack.get(path)).find((bytes) => bytes);
        if (archive === undefined) throw new Error(`library: no archive of ${path}`);
        files.write(`/library/${path}.a`, archive);
      }
      files.write("/build/compile.cfg", config(packages.filter(isPublic)));
      files.write(`/program/${MAIN}`, text);
      const name = fileHead(text).name || "main";
      files.write("/program/events.go", `package ${name}\n\nimport _ "${EVENTS}"\n`);
      const { code, output } = await tool(
        compiler,
        [
          ...["compile", "-o", "/build/main.a", "-p", "main", `-lang=go${language}`, "-complete"],
          ...["-dwarf=false", "-pack", "-trimpath", "/program=>.", ...flags],
          ...["-importcfg", "/build/compile.cfg", `./${MAIN}`, "./events.go"],
        ],
        files,
        signal,
      );
      return code === 0 ? { ok: true, output, files, packages, imports } : { ok: false, output };
    },

    async link({ files, packages }, signal) {
      files.write("/build/link.cfg", config(packages));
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
      return {
        ok: true,
        program: await WebAssembly.compile(program as Uint8Array<ArrayBuffer>),
      };
    },
  };
}
