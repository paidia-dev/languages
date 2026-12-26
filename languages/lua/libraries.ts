/**
 * Makes the site's libraries for the Lua package (docs/plan.md L61): the files that `require`
 * finds, and what each module holds (./library.ts). Each module is loaded once by the package's
 * own Lua, so one that this Lua cannot load stops the build. Run by modules/languages/lua.nix:
 *
 *   node languages/lua/libraries.ts <given.json> <out-dir> <lua.wasm>
 *
 * A published library is a package that is built, with its modules under `share/lua/5.5`, as those
 * of nixpkgs are, or a source with a rockspec, which says what its modules are.
 */
import { existsSync, globSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  buildLibraries,
  type Given,
  licenceOf,
  named,
  readText,
  Refused,
} from "../libraries-build.ts";
import { type Engine, loadEngine, preamble } from "./engine.ts";
import type { LuaLibrary, Module, Value } from "./library.ts";
import { CHUNK } from "./messages.ts";

const here = import.meta.dirname;
const PRELUDE = readFileSync(join(here, "prelude.lua"), "utf8");
const DESCRIBE = readFileSync(join(here, "describe.lua"), "utf8");
const ROCKSPEC = readFileSync(join(here, "rockspec.lua"), "utf8");

/** The comment that ends on the line above `line` (1-based) of `text`. */
export function commentAbove(text: string, line: number): string {
  const lines = text.split("\n");
  const found: string[] = [];
  for (let i = line - 2; i >= 0; i--) {
    const comment = /^\s*--+(?!\[=*\[)\s?(.*?)\s*$/.exec(lines[i] ?? "");
    if (!comment) break;
    found.unshift(comment[1] ?? "");
  }
  return found.join("\n").trim();
}

/** The module `require` finds in the file `path`: `mine/a.lua` and `mine/a/init.lua` are `mine.a`. */
const moduleOf = (path: string) => path.replace(/(\/init)?\.lua$/, "").replaceAll("/", ".");

/** Runs `program` with one argument, and gives the records it tells. */
function told(
  engine: Engine,
  program: string,
  argument: string,
  files: ReadonlyMap<string, string> = new Map(),
): string[][] {
  let said = "";
  const { status, text, exit } = engine.run(preamble({ argv: [argument] }) + PRELUDE, program, {
    write: (stream, written) => {
      if (stream === 2) said += written;
    },
    library: files,
  });
  if (exit !== undefined) throw new Error("it ends the program with os.exit");
  if (status !== 0) throw new Error((text.split("\n")[0] ?? "").replace(/:$/, ""));
  return said
    .split("\x1e")
    .slice(1)
    .map((record) => record.split("\x1f"));
}

/** Loads `module` and reads what describe.lua tells of it. */
function describe(engine: Engine, module: string, files: ReadonlyMap<string, string>): Module {
  const values = told(engine, DESCRIBE, module, files).map(
    ([name = "", type = "", parameters, source, line]): [string, Value] => {
      if (type !== "function" || parameters === undefined) return [name, { type }];
      const path = source?.startsWith("@") ? source.slice(1) : undefined;
      if (path === undefined || line === undefined) return [name, { type, parameters }];
      const summary = commentAbove(files.get(path) ?? "", Number(line));
      const place = `${path}:${line}`;
      return [name, { type, parameters, place, ...(summary === "" ? {} : { summary }) }];
    },
  );
  const [first, ...members] = values;
  return {
    ...(first?.[1] ?? { type: "nil" }),
    members: Object.fromEntries(members.sort(([a], [b]) => (a < b ? -1 : 1))),
  };
}

type Published = Given["libraries"][number];

/** A published library: what it is called, and its files by the path `require` finds. */
function published(library: Published, engine: Engine, version: string) {
  const name = named(library);
  const [binary] = globSync("lib/lua/*/**/*.so", { cwd: library.path });
  if (binary !== undefined) throw refused(name, binary);
  const root = join(library.path, "share/lua", version);
  if (!existsSync(root)) return fromSource(library, engine, version);
  const paths = globSync("**/*.lua", { cwd: root }).sort();
  const files = new Map(paths.map((path) => [path, readText(name, join(root, path))]));
  return { library, licence: licenceOf(library), files };
}

const refused = (name: string, c: string) =>
  new Refused(name, `it has a C part (${c}), which the Lua of a page cannot load`);

/** The same of a source, by its rockspec: at the root, or one for each version in a directory. */
function fromSource(library: Published, engine: Engine, version: string) {
  const directory = library.path;
  const specs = globSync(["*.rockspec", "rockspec{,s}/*.rockspec"], { cwd: directory });
  const { compare } = new Intl.Collator("en", { numeric: true });
  const spec = specs.sort((a, b) => compare(basename(a), basename(b))).at(-1);
  if (spec === undefined)
    throw new Refused(
      named(library),
      `it has no share/lua/${version} and no rockspec, which says what its modules are: its files can be one of the \`sources'`,
    );
  let facts: string[][];
  try {
    facts = told(engine, ROCKSPEC, readText(named(library), join(directory, spec)));
  } catch (error) {
    throw new Refused(named(library), `its ${spec} does not load: ${(error as Error).message}`);
  }
  const fact = (key: string) => facts.find(([k]) => k === key)?.[1];
  const name = fact("package") ?? library.name;
  const type = fact("type") ?? "builtin";
  if (type !== "builtin" && type !== "none")
    throw new Refused(
      name,
      `its rockspec builds it with ${type}: give the package that this makes, with share/lua/${version}`,
    );

  let modules = facts.flatMap(([key, module = "", file]) =>
    key === "module" ? [{ module, file }] : [],
  );
  if (modules.length === 0) {
    // As LuaRocks finds them.
    const at = ["src", "lua", "lib"].find((dir) => existsSync(join(directory, dir))) ?? "";
    modules = globSync("**/*.{lua,c}", { cwd: join(directory, at) })
      .sort()
      .filter((path) => at !== "" || !/^(spec|tests?|examples?)\//.test(path))
      .map((path) => ({
        module: moduleOf(path),
        file: path.endsWith(".lua") ? join(at, path) : undefined,
      }));
  }
  const files = new Map<string, string>();
  for (const { module, file } of modules) {
    if (!file) throw refused(name, module);
    if (!existsSync(join(directory, file)))
      throw new Refused(name, `its ${spec} names ${file}, which is not there`);
    const init = basename(file) === "init.lua" && !/(^|\.)init$/.test(module) ? "/init" : "";
    files.set(`${module.replaceAll(".", "/")}${init}.lua`, readText(name, join(directory, file)));
  }
  const license = library.license ?? fact("license");
  return {
    library: { ...library, name, version: fact("version") ?? library.version ?? "" },
    licence: licenceOf({ ...library, ...(license === undefined ? {} : { license }) }),
    files,
  };
}

if (import.meta.main)
  await buildLibraries(async ({ libraries, sources }, [wasm]) => {
    if (!wasm) throw new Error("usage: libraries.ts <given.json> <out-dir> <lua.wasm>");
    const engine = await loadEngine(readFileSync(wasm));
    const version = engine.version.replace(/^Lua (\d+\.\d+).*/, "$1");

    const all = [
      ...libraries.map((library) => published(library, engine, version)),
      ...sources.map((source) => ({
        library: source,
        licence: undefined,
        files: new Map(
          Object.entries(source.modules ?? {}).map(([module, path]) => [
            `${module.replaceAll(".", "/")}.lua`,
            readText(source.name, path),
          ]),
        ),
      })),
    ];

    const files = new Map(all.flatMap((one) => [...one.files]));
    return all.map(({ library, licence, files: own }) => {
      const name = named(library);
      if (own.has(CHUNK)) throw new Refused(name, `${CHUNK} is the program's own name`);
      const modules: LuaLibrary["modules"] = {};
      for (const [path, text] of own) {
        const wrong = engine.check(text);
        if (wrong.status !== 0)
          throw new Refused(name, `${path}: ${wrong.text.replace("main.lua:", "line ")}`);
        const module = moduleOf(path);
        try {
          modules[module] = describe(engine, module, files);
        } catch (error) {
          throw new Refused(
            name,
            `its module ${module} does not load: ${(error as Error).message}`,
          );
        }
      }
      const made: LuaLibrary = { files: Object.fromEntries(own), modules };
      return {
        name: library.name,
        version: "version" in library ? library.version : undefined,
        modules: Object.keys(modules),
        files: { ".json": JSON.stringify(made) },
        licence,
      };
    });
  });
