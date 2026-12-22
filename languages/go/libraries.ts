/**
 * Makes the site's libraries for the Go package (docs/plan.md L61): the packages of published
 * modules and of the site's own, compiled by Go's own `go` command for the js port, with what the
 * language server knows of them (./library.ts, `ADDED`). A module that does not build, or that
 * needs cgo, stops the build. Run by modules/languages/go.nix:
 *
 *   node languages/go/libraries.ts <given.json> <out-dir> <go-wasm> <go-library> <gopls.wasm>
 *
 * with `go` on the path. Of each library `given.json` has its module path, its version, where its
 * module proxy's files are, and perhaps which of its packages are wanted; of a source its import
 * path, and a directory or a file.
 */
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import process from "node:process";
import { buildLibraries, type Given, type Made, Refused } from "../libraries-build.ts";
import { licenceIn } from "../licences.ts";
import { computed } from "./cache.ts";
import { Files } from "./files.ts";
import type { ListedPackage } from "./go-command.ts";
import { isInternal } from "./imports.ts";
import { pack, unpack } from "../pack.ts";
import {
  ADDED,
  type AddedImports,
  CACHED,
  isPublic,
  LISTED,
  type LibraryIndex,
} from "./library.ts";
import { install, installCache, installModule } from "./server.ts";

type Library = Given["libraries"][number] & { packages?: string[] };

/** What `go list` says of a package, as much as is asked here. */
interface Listed extends ListedPackage {
  Dir: string;
  Standard?: boolean;
  /** Whether it is there only because another needs it. */
  DepOnly?: boolean;
  CgoFiles?: string[];
  /** The compiled archive. */
  Export?: string;
  Module?: NonNullable<ListedPackage["Module"]> & { Replace?: { Path: string } };
  Error?: { ImportStack?: string[]; Err: string };
}
const FIELDS = "ImportPath,Name,Dir,Standard,DepOnly,GoFiles,CgoFiles,Imports,Export,Module,Error";

/** Where the site's own modules are for the language server, and the published ones. */
const OWN = "/site";
const PUBLISHED = "/go/pkg/mod";

/** The site's own module as a directory `go` can read: a file alone is one, and a `go.mod` is made. */
function ownModule(name: string, from: string, language: string): string {
  const to = join(mkdtempSync(join(tmpdir(), "source-")), "module");
  if (statSync(from).isDirectory()) cpSync(from, to, { recursive: true });
  else {
    mkdirSync(to);
    // A store path's name starts with its hash.
    cpSync(from, join(to, basename(from).replace(/^[a-z0-9]{32}-/, "")));
  }
  chmodSync(to, 0o755);
  const file = join(to, "go.mod");
  if (!existsSync(file)) writeFileSync(file, `module ${name}\n\ngo ${language}\n`);
  const module = /^module\s+"?([^\s"]+)/m.exec(readFileSync(file, "utf8"))?.[1];
  if (module !== name)
    throw new Refused(name, `its go.mod calls the module ${module}: name it so in \`sources\``);
  return to;
}

await buildLibraries(async (given, [wasm, library, gopls]) => {
  if (!wasm || !library || !gopls)
    throw new Error("usage: libraries.ts <given.json> <out-dir> <go-wasm> <go-library> <gopls>");
  const std = JSON.parse(readFileSync(join(library, "library.json"), "utf8")) as LibraryIndex;
  const libraries = given.libraries as Library[];
  const names = [...libraries, ...given.sources].map((l) => l.name);
  const sources = given.sources.map((s) => ({
    name: s.name,
    directory: ownModule(s.name, s.path ?? "", std.version),
  }));

  // A module that needs all of them, as a site's program would.
  const work = mkdtempSync(join(tmpdir(), "libraries-"));
  writeFileSync(
    join(work, "go.mod"),
    [
      `module play\n\ngo ${std.version}\n`,
      ...libraries.map((l) => `require ${l.name} ${l.version}`),
      ...sources.map((s) => `require ${s.name} v0.0.0\nreplace ${s.name} => ${s.directory}`),
      "",
    ].join("\n"),
  );
  const patterns = [
    ...libraries.flatMap((l) =>
      (l.packages ?? ["..."]).map((path) => (path === "." ? l.name : `${l.name}/${path}`)),
    ),
    ...sources.map((s) => `${s.name}/...`),
  ];
  const go = (args: string[], cgo: "0" | "1") => {
    try {
      return execFileSync("go", args, {
        cwd: work,
        encoding: "utf8",
        maxBuffer: 1 << 30,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          GOOS: "js",
          GOARCH: "wasm",
          CGO_ENABLED: cgo,
          GOPROXY: libraries.map((l) => `file://${l.path}`).join(",") || "off",
          // Nix has the hash of what the proxy gives.
          GONOSUMDB: "*",
          GOFLAGS: `${process.env["GOFLAGS"] ?? ""} -mod=mod`,
        },
      });
    } catch (error) {
      const said = String((error as { stderr?: string }).stderr ?? error).trim();
      throw new Refused(names.find((name) => said.includes(name)) ?? names.join(", "), said);
    }
  };
  const list = (cgo: "0" | "1", ...flags: string[]) =>
    new Map(
      go(["list", "-e", "-deps", ...flags, `-json=${FIELDS}`, "--", ...patterns], cgo)
        .split(/(?<=^\})\n/m)
        .filter((text) => text.trim() !== "")
        .map((text) => JSON.parse(text) as Listed)
        .map((p) => [p.ImportPath, p]),
    );
  const withC = list("1");
  const listed = list("0", "-trimpath", "-export");

  // What a program may import, and what that needs. A command is no library.
  const wanted = new Set<string>();
  const want = (path: string, from?: string) => {
    if (wanted.has(path) || path === "unsafe") return;
    const p = listed.get(path);
    const owner = p?.Module?.Path ?? listed.get(from ?? "")?.Module?.Path ?? names.join(", ");
    if ((withC.get(path)?.CgoFiles?.length ?? 0) > 0 && (p?.Error || !p?.GoFiles?.length))
      throw new Refused(owner, `its package ${path} needs cgo, and a page has no C code`);
    if (p?.Error || p === undefined) {
      if (p?.Module === undefined && from !== undefined)
        throw new Refused(
          owner,
          `its package ${from} imports ${path}, which is not among the libraries`,
        );
      throw new Refused(owner, `its package ${path} does not build: ${p?.Error?.Err.trim()}`);
    }
    wanted.add(path);
    for (const needed of p.Imports ?? []) want(needed, path);
  };
  const cgo = [...withC.values()].filter((p) => !p.DepOnly && p.Name !== "main");
  for (const p of [...cgo, ...listed.values()])
    if (!p.DepOnly && p.Name !== "main" && !isInternal(p.ImportPath)) {
      // Left out by its build constraints, as the part of a module for another system is.
      if (!listed.has(p.ImportPath) && !p.CgoFiles?.length) continue;
      // A directory that holds only tests is no package to import.
      if (!p.Error && !p.GoFiles?.length && !p.CgoFiles?.length) continue;
      want(p.ImportPath);
    }

  const packages = [...wanted].flatMap((path) => listed.get(path) ?? []);
  for (const { ImportPath: path, Export: archive = "", Standard } of packages) {
    if (!Standard) continue;
    // Compiled again here, they must be the ones that the package holds.
    const own = readFileSync(join(wasm, "archives", `${path}.a`));
    if (std.packages[path] === undefined || !own.equals(readFileSync(archive)))
      throw new Error(`${path}: not the standard library of the package`);
  }

  const modules = new Map<string, Listed[]>();
  for (const p of packages)
    if (!p.Standard) {
      const name = p.Module?.Path ?? "";
      modules.set(name, [...(modules.get(name) ?? []), p]);
    }
  const missing = names.find((name) => !modules.has(name));
  if (missing !== undefined)
    throw new Refused(missing, "it has no package that builds for a page (GOOS=js, GOARCH=wasm)");

  // As the language server sees them: the published ones where `go` keeps them.
  const cache = join(process.env["GOPATH"] ?? "", "pkg/mod");
  const packed = [...modules].map(([name, own]) => {
    const [first] = own;
    const { Version = "", GoVersion, Replace, Dir = "" } = first?.Module ?? {};
    const place = Replace ? `${OWN}/${name}` : join(PUBLISHED, relative(cache, Dir));
    const module = {
      Path: name,
      ...(Replace ? {} : { Version }),
      Dir: place,
      GoMod: `${place}/go.mod`,
      ...(GoVersion ? { GoVersion } : {}),
    };
    const files = new Map<string, Uint8Array>();
    const said = own.map((p): ListedPackage => {
      const directory = join(place, relative(Dir, p.Dir));
      for (const file of p.GoFiles ?? [])
        files.set(`${directory}/${file}`, readFileSync(join(p.Dir, file)));
      const { ImportPath, Name, GoFiles = [], Imports = [] } = p;
      return { ImportPath, Name, GoFiles, Imports, Dir: directory, Module: module };
    });
    files.set(LISTED, Buffer.from(JSON.stringify(said)));
    // A module has the text of its licence at its root, and no name of it.
    const licence = Replace ? undefined : licenceIn(Dir);
    return { name, version: Replace ? undefined : Version, licence, own, files };
  });

  // The language server's work on them, a module after those it needs.
  const files = new Files();
  install(files, unpack(readFileSync(join(library, "sources.pack"))));
  installCache(files, unpack(readFileSync(join(library, "cache.pack"))));
  const added = packed.flatMap((one) => installModule(files, one.files));
  const caches = await computed(
    files,
    { gopls, glue: join(wasm, "wasm_exec.js"), version: std.version },
    packed.map((one) => one.own.map((p) => p.ImportPath).filter(isPublic)),
    added,
  );

  return packed.map(({ name, version, licence, own, files: editor }, n): Made => {
    for (const [path, bytes] of caches[n] ?? []) editor.set(CACHED + path, bytes);
    const imports: AddedImports = Object.fromEntries(
      own.map((p) => [p.ImportPath, (p.Imports ?? []).filter((path) => path !== "unsafe")]),
    );
    return {
      name,
      version,
      modules: own.map((p) => p.ImportPath).filter(isPublic),
      licence,
      files: {
        [ADDED.imports]: JSON.stringify(imports),
        [ADDED.run]: pack(own.map((p) => [p.ImportPath, readFileSync(p.Export ?? "")] as const)),
        [ADDED.editor]: pack([...editor]),
      },
    };
  });
});
