/**
 * Makes the site's libraries for the Zig package (docs/plan.md L61): the modules of published packages,
 * as their own build scripts offer them, and of the site's own code. Run by modules/languages/zig.nix,
 * with `zig` of the package's version on the path:
 *
 *   node languages/zig/libraries.ts <given.json> <out-dir> <zig.wasm> <library.tar>
 *
 * A published library is a directory with `build.zig` and `build.zig.zon`; the packages that it needs
 * are named beside it. A module of the site's own is a file, or a directory with `root.zig`,
 * `<name>.zig` or one file only. A program gets Zig's text, so a library costs what its files are.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { buildLibraries, type Given, licenceOf, type Made, Refused } from "../libraries-build.ts";
import { pack } from "../pack.ts";
import { Compiler } from "./compiler.ts";
import { messages } from "./messages.ts";
import { Source } from "./source.ts";

/** A module as the compiler gets it (./compiler.ts): `modules.json` of a library lists its own. */
export interface Module {
  name: string;
  /** Its file, from the directory of the libraries. */
  root: string;
  /** Whether a program can import it by its name; else only another module does. */
  offered: boolean;
  /** What it imports: the name there, and the module's. */
  needs: [as: string, module: string][];
}

/** The names that Zig has itself. */
const TAKEN = new Set(["std", "builtin", "root", "main"]);
/** The file that the language server takes a module for (modules/languages/_zig/zls.patch). */
const ROOT = ".root.zig";
/** What a build script says (./compiler/modules.zig). */
const SAID = /^@(offers|module|import)\t(.*)$/gm;

interface Found {
  root: string;
  package: string | undefined;
  name: string;
  offered: boolean;
  needs: [as: string, module: number][];
}

const work = process.env["TMPDIR"];
if (!work) throw new Error("libraries.ts runs in a Nix build, which sets TMPDIR");

function zig(args: string[], cwd: string) {
  const cache = join(work as string, "zig-cache");
  return spawnSync("zig", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ZIG_GLOBAL_CACHE_DIR: cache, ZIG_LOCAL_CACHE_DIR: cache },
  });
}

/** The modules of the packages, by the numbers that ./compiler/modules.zig gives them. */
function offered(libraries: Given["libraries"]): Map<number, Found> {
  const found = new Map<number, Found>();
  if (libraries.length === 0) return found;
  const build = join(work as string, "libraries");
  mkdirSync(join(build, "packages"), { recursive: true });
  for (const [n, { name, path }] of libraries.entries()) {
    if (!existsSync(join(path, "build.zig")) || !existsSync(join(path, "build.zig.zon")))
      throw new Refused(name, "it has no build.zig and build.zig.zon, which a package of Zig has");
    cpSync(path, join(build, "packages", String(n)), { recursive: true });
    // Another package finds it by its hash, as if it had been downloaded.
    const fetched = zig(["fetch", join(build, "packages", String(n))], build);
    if (fetched.status !== 0)
      throw new Refused(name, `Zig cannot read it:\n${fetched.stderr.trim()}`);
  }
  const numbers = [...libraries.keys()];
  const packages = numbers.map((n) => `.@"${n}" = .{ .path = "packages/${n}" }`).join(", ");
  writeFileSync(
    join(build, "build.zig.zon"),
    `.{ .name = .libraries, .version = "0.0.0", .fingerprint = 0x3add55a94ff8748f, .dependencies = .{ ${packages} }, .paths = .{""} }\n`,
  );
  writeFileSync(
    join(build, "build.zig"),
    readFileSync(join(import.meta.dirname, "compiler/modules.zig")),
  );
  const ran = zig(["build", "--color", "off"], build);
  if (ran.status !== 0)
    throw new Refused(
      libraries.map((l) => l.name).join(", "),
      `Zig cannot build the package; one that it needs may be missing here:\n${ran.stderr.trim()}`,
    );
  for (const [, kind, rest = ""] of ran.stderr.matchAll(SAID)) {
    const [number, ...values] = rest.split("\t");
    const at = Number(number);
    const module: Found = found.get(at) ?? {
      root: "",
      package: undefined,
      name: "",
      offered: false,
      needs: [],
    };
    found.set(at, module);
    if (kind === "offers") {
      module.package = libraries[Number(values[0])]?.name;
      module.name = values[1] ?? "";
      module.offered = true;
    } else if (kind === "import") module.needs.push([values[0] ?? "", Number(values[1])]);
    else {
      module.root = values[1] ? resolve(build, values[1]) : "";
      if (values[0] !== "0") module.root = "";
    }
  }
  return found;
}

/** The files of a module: Zig's below the directory of its root, and those they embed. */
function filesOf(library: string, name: string, root: string): [path: string, data: Uint8Array][] {
  const directory = dirname(root);
  const files = new Map<string, Uint8Array>();
  for (const file of globSync("**/*.{zig,zon}", { cwd: directory }).sort()) {
    const path = join(directory, file);
    if (!statSync(path).isFile() || /(?:^|\/)(?:build\.zig(?:\.zon)?$|\.zig-cache\/)/.test(file))
      continue;
    const data = readFileSync(path);
    files.set(file, data);
    for (const [, embedded = ""] of data.toString("utf8").matchAll(/@embedFile\("([^"\\]+)"\)/g)) {
      const other = join(dirname(path), embedded);
      const at = relative(directory, other);
      if (!at.startsWith("..") && existsSync(other)) files.set(at, readFileSync(other));
    }
  }
  files.set(ROOT, readFileSync(root));
  if (!files.has(basename(root))) throw new Refused(library, `${basename(root)} is no file of Zig`);
  return [...files].map(([file, data]) => [`${name}/${file}`, new Uint8Array(data)]);
}

/** The root of the site's own module. */
function rootOf(name: string, path: string): string {
  if (!statSync(path).isDirectory()) return path;
  const files = globSync("*.zig", { cwd: path });
  const own = ["root.zig", `${name}.zig`].find((file) => files.includes(file));
  const root = own ?? (files.length === 1 ? files[0] : undefined);
  if (root === undefined) throw new Refused(name, `it has no root.zig and no ${name}.zig`);
  return join(path, root);
}

await buildLibraries(async ({ libraries, sources }, [wasm, library]) => {
  if (!wasm || !library) throw new Error("usage: libraries.ts <given> <out> <zig> <library>");
  const found = offered(libraries);
  const names = new Map<number, string>();
  for (const [at, { name, package: from = "" }] of found) {
    if (TAKEN.has(name))
      throw new Refused(from, `its module ${name} has a name that Zig takes itself`);
    names.set(at, name === "" ? `module-${at}` : name);
  }
  /** The package that a module without a name of its own is a part of. */
  const owner = ({ package: from, root }: Found) =>
    from ??
    libraries.find((_, n) => root.includes(`/packages/${n}/`))?.name ??
    libraries[0]?.name ??
    "";
  const made: Made[] = libraries.map((given) => {
    const own = [...found].filter(([, module]) => owner(module) === given.name);
    const modules = own.map(([at, { root, needs, offered: open }]): Module => {
      const name = names.get(at) as string;
      if (root === "")
        throw new Refused(
          given.name,
          `its module ${name} is made by its build script, or links C code, which this Zig cannot`,
        );
      return {
        name,
        root: `${name}/${basename(root)}`,
        offered: open,
        needs: needs.map(([as, module]) => [as, names.get(module) as string]),
      };
    });
    const files = own.flatMap(([at, { root }]) =>
      filesOf(given.name, names.get(at) as string, root),
    );
    return {
      name: given.name,
      version: given.version,
      modules: modules.filter((m) => m.offered).map((m) => m.name),
      licence: licenceOf(given),
      files: { ".pack": pack([["modules.json", encode(modules)], ...files]) },
    };
  });
  const open = [...found].filter(([, m]) => m.offered).map(([at]) => names.get(at) as string);
  for (const { name, path = "" } of sources) {
    if (TAKEN.has(name)) throw new Refused(name, "it has a name that Zig takes itself");
    // The name of a file in the store starts with its hash.
    const root = rootOf(name, path);
    const single = !statSync(path).isDirectory();
    const files = single
      ? [`${name}/${name}.zig`, `${name}/${ROOT}`].map((at): [string, Uint8Array] => [
          at,
          new Uint8Array(readFileSync(path)),
        ])
      : filesOf(name, name, root);
    const others = [...open, ...sources.map((s) => s.name).filter((other) => other !== name)];
    const module: Module = {
      name,
      root: single ? `${name}/${name}.zig` : `${name}/${basename(root)}`,
      offered: true,
      needs: others.map((other) => [other, other]),
    };
    made.push({
      name,
      modules: [name],
      files: { ".pack": pack([["modules.json", encode([module])], ...files]) },
    });
  }
  // Each must be one that a program can import: Zig reads its files, and what they import.
  const packs = made.map((m) => m.files[".pack"] as Uint8Array);
  const read = (path: string) => new Uint8Array(readFileSync(path));
  const compiler = new Compiler(await WebAssembly.compile(read(wasm)), read(library), packs);
  for (const { name, modules } of made)
    for (const module of modules) {
      const source = new Source(`comptime {\n    _ = @import("${module}");\n}\n`);
      const ran = await compiler.build(source, { what: "test", check: true });
      if (ran.ok) continue;
      const [first] = messages(ran.stderr, source);
      throw new Refused(name, `Zig does not compile it:\n${first?.message ?? ran.stderr.trim()}`);
    }
  return made;
});

function encode(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}
