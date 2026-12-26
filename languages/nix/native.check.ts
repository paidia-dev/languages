/**
 * Compares this package with the native Nix of the same version, letter by letter:
 *
 * - Nix's own tests of the language, with the options and the expected texts of the tests;
 * - nixpkgs' tests of `lib`, with the library as the package ships it;
 * - corpus/expressions.txt, values and errors of the language and its builtins, and corpus/regexes.nix,
 *   112 regular expressions on 64 strings;
 * - the path of a derivation that hangs on thousands of others: a package of nixpkgs;
 * - the examples, in each of the four outputs, with the arguments that ask for Nix's own layout.
 *
 * All but the last run the module as it is, under a file system of the check's; the examples run in
 * the package's own worker, in the world the sandbox frame gives it. Run by the `nix-native` check:
 *
 *   node languages/nix/native.check.ts <package-dir> <nix.js and nix.wasm> <nix> <Nix's tests/functional/lang> <nixpkgs>
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { Manifest } from "@paidia/protocol";
import type { Library } from "./evaluate.ts";
import { startRuns } from "../runs.check.ts";

const [dir, build, native, tests, nixpkgs] = process.argv.slice(2);
if (!dir || !build || !native || !tests || !nixpkgs)
  throw new Error("usage: native.check.ts <package-dir> <build> <nix> <tests> <nixpkgs>");

/** What the check gives a file system: files, some of them programs, and links. */
interface Tree {
  files: Record<string, { data: Uint8Array | string; program?: boolean }>;
  links?: [path: string, to: string][];
}

interface Nix {
  ENV: Record<string, string>;
  FS: {
    init(input: () => number | null, out: (c: number) => void, err: (c: number) => void): void;
    mkdirTree(path: string): void;
    writeFile(path: string, data: Uint8Array | string): void;
    chmod(path: string, mode: number): void;
    symlink(to: string, path: string): void;
    chdir(path: string): void;
  };
  callMain(argv: string[]): Promise<number>;
}

// The glue is a worker's: it asks for the address of its script.
const world = globalThis as { self?: unknown; location?: unknown };
world.self ??= globalThis;
world.location ??= { href: "file:///nix.js" };
const create = createRequire(import.meta.url)(join(build, "nix.js")) as (o: object) => Promise<Nix>;
const module = new WebAssembly.Module(readFileSync(join(build, "nix.wasm")));
const home = mkdtempSync(join(tmpdir(), "nix-"));
mkdirSync(join(home, "etc"));

interface Ran {
  status: number;
  out: string;
  err: string;
}

/** Runs nix.wasm as `nix-instantiate`. */
async function ours(
  argv: string[],
  tree: Tree = { files: {} },
  { env = {}, cwd = "/", stdin = "" }: { env?: object; cwd?: string; stdin?: string } = {},
): Promise<Ran> {
  const input = Buffer.from(stdin);
  const out: number[] = [];
  const err: number[] = [];
  let at = 0;
  const program = await create({
    instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) {
      const instance = new WebAssembly.Instance(module, imports);
      done(instance);
      return instance.exports;
    },
    noInitialRun: true,
    thisProgram: "nix-instantiate",
    stacks: true,
    event: () => {},
    preRun: [
      ({ ENV, FS }: Nix) => {
        for (const name of Object.keys(ENV)) delete ENV[name];
        Object.assign(ENV, env);
        FS.init(
          () => input[at++] ?? null,
          (c) => out.push(c),
          (c) => err.push(c),
        );
      },
    ],
  });
  const { FS } = program;
  const made = new Set<string>();
  const within = (path: string) => {
    const parent = dirname(path);
    if (!made.has(parent)) FS.mkdirTree(parent);
    made.add(parent);
  };
  for (const [path, { data, program }] of Object.entries(tree.files)) {
    within(path);
    FS.writeFile(path, data);
    if (program) FS.chmod(path, 0o755);
  }
  for (const [path, to] of tree.links ?? []) {
    within(path);
    FS.symlink(to, path);
  }
  FS.mkdirTree(cwd);
  FS.chdir(cwd);
  const status = await program.callMain([...argv]);
  return { status, out: Buffer.from(out).toString(), err: Buffer.from(err).toString() };
}

/** Runs the native command `name` without a configuration of the machine's. */
function theirs(name: string, argv: string[], options: { env?: object; cwd?: string } = {}): Ran {
  const { status, stdout, stderr, error } = spawnSync(join(native as string, "bin", name), argv, {
    encoding: "utf8",
    maxBuffer: 1 << 30,
    cwd: options.cwd ?? "/",
    env: {
      HOME: "/homeless",
      NIX_PATH: "",
      NIX_CONF_DIR: join(home, "etc"),
      NIX_STATE_DIR: join(home, "state"),
      ...options.env,
    },
  });
  if (error) throw error;
  return { status: status ?? -1, out: stdout, err: stderr };
}

/** The files and links below `from`, as they are to be below `to`. */
function tree(from: string, to = from, into: Tree = { files: {} }): Tree {
  into.links ??= [];
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const [path, at] = [join(from, entry.name), join(to, entry.name)];
    if (entry.isDirectory()) tree(path, at, into);
    else if (entry.isSymbolicLink()) into.links.push([at, readlinkSync(path)]);
    else {
      const program = (statSync(path).mode & 0o111) !== 0;
      into.files[at] = { data: readFileSync(path), program };
    }
  }
  return into;
}

let failed = 0;
const counts: Record<string, number> = {};
function same(group: string, name: string, got: unknown, want: unknown) {
  counts[group] = (counts[group] ?? 0) + 1;
  const [a, b] = [got, want].map((v) => (typeof v === "string" ? v : JSON.stringify(v)));
  if (a === b) return;
  failed++;
  console.log(
    `FAIL ${group}: ${name}\n--- Nix\n${b?.slice(-2500)}\n--- this build\n${a?.slice(-2500)}`,
  );
}

// Nix's command ends a mistake in its arguments with a line that this one leaves out: a page has no
// `--help`.
const settled = ({ status, out, err }: Ran) => ({
  status,
  out,
  err: err.replace(/^Try '[^']*nix-instantiate --help' for more information\.\n/m, ""),
});

// Nix's tests of the language, as tests/functional/lang.sh runs them.
{
  const lang = tree(tests, "/pwd/lang");
  const read = (name: string) => {
    const file = lang.files[`/pwd/lang/${name}`];
    return file && Buffer.from(file.data as Uint8Array).toString();
  };
  // As the script beside such a test: without the line numbers of Nix's own files.
  const without = (name: string, text: string) =>
    read(`${name}.postprocess`) === undefined
      ? text
      : text.replace(/[0-9 ]{7}[0-9]([^0-9])/g, "<number>$1").replace(/[0-9]+/g, "<number>");
  const common = ["--extra-experimental-features", "nix-command flakes", "--show-trace"];
  for (const file of readdirSync(tests)) {
    const [, name, kind, ending] = /^((parse|eval)-(okay|fail)-.*)\.nix$/.exec(file) ?? [];
    if (!name || read(`${name}.exp-disabled`) !== undefined) continue;
    const flags = read(`${name}.flags`)?.replace(/#.*/g, "").trim().split(/\s+/).filter(Boolean);
    const xml = read(`${name}.exp.xml`) !== undefined;
    const okay = ending === "okay";
    const argv =
      kind === "parse"
        ? ["--parse", "-"]
        : !okay
          ? [...(flags ?? ["--eval", "--strict"]), `lang/${file}`]
          : xml
            ? ["--eval", "--xml", "--no-location", "--strict", `lang/${file}`]
            : [...(flags ?? []), "--eval", "--strict", `lang/${file}`];
    const ran = await ours([...common, ...argv], lang, {
      cwd: "/pwd",
      stdin: (kind === "parse" && read(file)) || "",
      env: {
        TEST_VAR: "foo",
        HOME: "/fake-home",
        ...(kind === "eval" && okay && !xml && { NIX_PATH: "lang/dir3:lang/dir4" }),
      },
    });
    const { status, out, err } = settled(ran);
    const help = /^Try 'nix-instantiate --help' for more information\.\n/m;
    same(
      "Nix's tests of the language",
      name,
      [status, okay ? without(name, out) : "", xml ? "" : without(name, err)],
      [
        okay ? 0 : 1,
        okay ? (read(`${name}.exp${xml ? ".xml" : ""}`) ?? "") : "",
        xml ? "" : (read(`${name}.err.exp`) ?? "").replace(help, ""),
      ],
    );
  }
}

// nixpkgs' tests of `lib', on the library that the package ships.
const library = JSON.parse(readFileSync(join(dir, "library.json"), "utf8")) as Library;
{
  const shipped: Tree = {
    files: Object.fromEntries(
      Object.entries(library.files).map(([path, data]) => [path, { data }]),
    ),
  };
  tree(join(nixpkgs, "lib/tests"), "/libraries/nixpkgs/lib/tests", shipped);
  tree(join(nixpkgs, "lib/path/tests"), "/libraries/nixpkgs/lib/path/tests", shipped);
  const at = (root: string, text: string) => text.replaceAll("$lib", root);
  for (const argv of [
    ["$lib/tests/misc.nix"],
    ["$lib/tests/systems.nix"],
    ["$lib/tests/fetchers.nix"],
    ["--json", "$lib/path/tests/unit.nix", "--argstr", "libpath", "$lib"],
    [
      "-E",
      "let lib = import $lib; in [ (builtins.attrNames lib) lib.version lib.trivial.release ]",
    ],
  ]) {
    const [here, there] = ["/libraries/nixpkgs/lib", join(nixpkgs, "lib")];
    const flags = ["--eval", "--strict"];
    const got = await ours([...flags, ...argv.map((a) => at(here, a))], shipped);
    const want = theirs("nix-instantiate", [
      ...["--store", "dummy://", ...flags],
      ...argv.map((a) => at(there, a)),
    ]);
    same("nixpkgs' tests of lib", argv.join(" "), got, want);
  }
}

// Expressions of the language and its builtins, one on a line.
const corpus = join(import.meta.dirname, "corpus");
const expressions = readFileSync(join(corpus, "expressions.txt"), "utf8").split("\n");
for (const line of expressions.filter((l) => l !== "" && !l.startsWith("# "))) {
  const argv = ["--eval", "--strict", "-E", line];
  const got = await ours(argv, undefined, { env: { HOME: "/homeless" } });
  const want = theirs("nix-instantiate", ["--store", "dummy://", ...argv]);
  same("expressions", line, settled(got), settled(want));
}
{
  const path = join(corpus, "regexes.nix");
  const file: Tree = { files: { [path]: { data: readFileSync(path) } } };
  const ask = (regex: string) => ["--eval", "--strict", path, "--arg", "regex", regex];
  const all = theirs("nix-instantiate", ["--store", "dummy://", "--json", ...ask("null")]);
  const { regexes } = JSON.parse(all.out) as { regexes: string[] };
  for (const [i, regex] of regexes.entries()) {
    const got = await ours(ask(`${i}`), file);
    same(
      "regular expressions",
      regex,
      got,
      theirs("nix-instantiate", ["--store", "dummy://", ...ask(`${i}`)]),
    );
  }
}

// A package of nixpkgs: its path is a hash over everything it is built from.
{
  const all = tree(nixpkgs);
  const expression = `with import ${nixpkgs} { system = "x86_64-linux"; config = { }; overlays = [ ]; };
    map (p: p.drvPath) [ hello firefox python3Packages.numpy ]`;
  const argv = ["--eval", "--strict", "-E", expression];
  const want = theirs("nix-instantiate", ["--store", "dummy://?read-only=false", ...argv]);
  same("packages of nixpkgs", "derivation paths", await ours(argv, all), want);
}

// The examples, in the package's own worker.
const { open, produce, close } = await startRuns(dir, ".nix");
const { examples } = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
for (const example of examples) {
  const file = basename(example.path);
  const text = readFileSync(join(dir, example.path), "utf8");
  const files = (example.files ?? []).map(({ path, source }) => ({
    name: path,
    text: readFileSync(join(dir, source), "utf8"),
  }));
  const page = join(home, "page");
  mkdirSync(page, { recursive: true });
  for (const { name, text } of files) writeFileSync(join(page, name), text);
  const path = join(page, "main.nix");
  writeFileSync(path, text);
  const search = { NIX_PATH: `nixpkgs=${nixpkgs}` };
  const given = file === "input.nix" ? ["--argstr", "name", "Ada", "--arg", "count", "3"] : [];
  const uri = open(text, undefined, { files });
  const nix = (argv: string[]) => {
    const { status, out, err } = theirs(
      "nix-instantiate",
      ["--store", "dummy://?read-only=false", ...argv, path, ...given],
      { env: search },
    );
    const here = (said: string) => said.replaceAll(page, "/page");
    return { status, out: here(out), err: here(err) };
  };

  const eager = ["--eval", "--strict"];
  const value = await produce(uri, "run", { argv: [...eager, ...given] });
  const wanted = nix(eager);
  same(
    "examples",
    `${file}, the value`,
    [value.status, ...lines(stripVTControlCharacters(value.printed))],
    [wanted.status === 0 ? "ok" : "error", ...lines(wanted.err + wanted.out)],
  );
  const parsed = await produce(uri, "parsed");
  same("examples", `${file}, parsed`, parsed.code, nix(["--parse"]).out);
  if (wanted.status !== 0) continue;
  const json = await produce(uri, "json", { argv: given });
  const asked = nix([...eager, "--json"]);
  // A value that has no JSON, such as a function: the evaluation went well, and Nix's words say why.
  if (asked.status !== 0)
    same(
      "examples",
      `${file}, no JSON`,
      [json.code, ...lines(json.printed)],
      ["", ...lines(asked.err)],
    );
  else same("examples", `${file}, JSON`, JSON.parse(json.code), JSON.parse(asked.out));
}
{
  // The derivations of an example, as `nix derivation show` has them from a store.
  const text = readFileSync(join(dir, "examples/derivation.nix"), "utf8");
  const path = join(home, "page/main.nix");
  writeFileSync(path, text);
  const store = ["--store", join(home, "store")];
  const made = theirs("nix-instantiate", [...store, path]);
  const show = theirs("nix", [
    ...["--extra-experimental-features", "nix-command", "derivation", "show", ...store],
    ...lines(made.out).map((line) => line.replace(join(home, "store"), "")),
  ]);
  if (show.status !== 0) console.log(made.err, show.err);
  const got = await produce(open(text), "derivations");
  same("examples", "derivation.nix, derivations", JSON.parse(got.code), JSON.parse(show.out));
}

function lines(text: string): string[] {
  return text.split("\n").filter((line) => line !== "");
}

console.log(counts, `${failed} differ`);
if (failed > 0) process.exit(1);
await close();
