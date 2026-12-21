/**
 * Go's own compiler and linker, `cmd/compile` and `cmd/link` of the release built for its js port
 * (modules/languages/go.nix), run in this worker as `go build` runs them: a program's files and
 * the library's archives in memory, a WebAssembly module out.
 */
import { Files, type Stdio } from "./files.ts";
import { closure, importsOf, isPublic, type LibraryIndex, PACKS, unpack } from "./library.ts";
import { run } from "./process.ts";

export interface Source {
  name: string;
  text: string;
}

/** What the compiler made of a program: what the linker needs, and what it wrote. */
export type Compiled =
  | { ok: true; output: string; files: Files; packages: string[]; imports: Set<string> }
  | { ok: false; output: string };

export interface Toolchain {
  /** Go's version, as `1.27.5`. */
  version: string;
  /** Compiles the files as the one package of a program, with further flags of the compiler. */
  compile(files: readonly Source[], flags: string[], signal: AbortSignal): Promise<Compiled>;
  /** Links a compiled program: the program, or what the linker wrote. */
  link(
    compiled: Compiled & { ok: true },
    signal: AbortSignal,
  ): Promise<{ ok: true; program: WebAssembly.Module } | { ok: false; output: string }>;
}

const ENVIRONMENT = { GOOS: "js", GOARCH: "wasm", TMPDIR: "/tmp" };

async function wasm(path: string): Promise<WebAssembly.Module> {
  return WebAssembly.compileStreaming(await fetch(path));
}

export async function loadToolchain(): Promise<Toolchain> {
  const [compiler, linker, index] = await Promise.all([
    wasm("compile.wasm"),
    wasm("link.wasm"),
    fetch("library.json").then((r) => r.json() as Promise<LibraryIndex>),
  ]);

  const packs = new Map<string, Promise<Map<string, Uint8Array>>>();
  const load = (name: string) => {
    let pack = packs.get(name);
    if (pack === undefined) {
      pack = fetch(`library/${name}.pack`)
        .then((r) => r.arrayBuffer())
        .then((bytes) => unpack(new Uint8Array(bytes)));
      packs.set(name, pack);
    }
    return pack;
  };
  await load(PACKS[0]?.name ?? "");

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
    const code = await run({ module, argv, env, files, cwd, stdio, alone: true, signal });
    return { code, output };
  };

  const language = /^\d+\.\d+/.exec(index.version)?.[0] ?? "";
  const config = (paths: string[]) =>
    paths.map((path) => `packagefile ${path}=/library/${path}.a\n`).join("");

  return {
    version: index.version,

    async compile(sources, flags, signal) {
      const imports = importsOf(
        index,
        sources.map((s) => s.text),
      );
      // The linker takes the runtime with every program.
      const packages = [...closure(index, ["runtime", ...imports])];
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
      for (const { name, text } of sources) files.write(`/program/${name}`, text);
      const { code, output } = await tool(
        compiler,
        [
          ...["compile", "-o", "/build/main.a", "-p", "main", `-lang=go${language}`, "-complete"],
          ...["-dwarf=false", "-pack", "-trimpath", "/program=>.", ...flags],
          ...["-importcfg", "/build/compile.cfg", ...sources.map((s) => `./${s.name}`)],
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
