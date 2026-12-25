/**
 * Makes the site's libraries for the Prolog package (docs/plan.md L61): the module files of packs
 * and of the site's own, compiled by the package's own SWI-Prolog to its `.qlf` files, as its own
 * libraries are. Each is then loaded as a program would, so one that this SWI-Prolog cannot load
 * stops the build. Run by modules/languages/prolog.nix:
 *
 *   node languages/prolog/libraries.ts <given.json> <out-dir> <swipl-dir>
 */
import { existsSync, globSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { runInThisContext } from "node:vm";
import { buildLibraries, type Given, licenceOf, readText, Refused } from "../libraries-build.ts";
import { pack } from "../pack.ts";
import { boot, fresh, SITE } from "./swipl.ts";

/** Whether a file is a module, and not a part that one includes. */
const isModule = (text: string) => /^:-\s*module\s*\(/m.test(text.replace(/\/\*[\s\S]*?\*\//g, ""));

/** A pack as SWI-Prolog's own `pack_install` takes it: pack.pl, and the files under prolog/. */
function readPack(library: Given["libraries"][number]) {
  const directory = library.path;
  const file = join(directory, "pack.pl");
  if (!existsSync(file))
    throw new Refused(basename(directory), "it has no pack.pl, so it is no pack of SWI-Prolog's");
  const facts = readText(directory, file);
  const fact = (name: string) =>
    new RegExp(`^${name}\\(\\s*'?([^')]+)'?\\s*\\)`, "m").exec(facts)?.[1];
  const name = fact("name") ?? basename(directory);
  const [c] = globSync("**/*.{c,cc,cpp,cxx}", { cwd: directory });
  if (c !== undefined)
    throw new Refused(name, `it has a C part (${c}), which the SWI-Prolog of a page cannot load`);
  const root = join(directory, "prolog");
  const files = new Map(
    globSync("**/*.pl", { cwd: root })
      .sort()
      .map((path) => [path, readText(name, join(root, path))]),
  );
  return { name, version: fact("version"), files, licence: licenceOf(library) };
}

/** Loads `program`; what SWI-Prolog said is wrong, or nothing. */
async function wrong(
  program: string,
  files: Record<string, string | Uint8Array>,
  read: (instance: Instance) => void = () => {},
) {
  let said = "";
  const write = (stream: string, text: string) => {
    if (stream === "stderr") said += text;
  };
  const instance = await fresh({ ...files, "/work/main.pl": program }, { write });
  const { errors } = instance.call("load", "run", ["/work/main.pl"]) as { errors: number };
  instance.flush();
  if (errors === 0) read(instance);
  // The first line of the first message, without its place in the program made here.
  return errors === 0 ? undefined : /^ERROR: +(?!main\.pl:\d+:$)(.*)/m.exec(said)?.[1] || said;
}
type Instance = Awaited<ReturnType<typeof fresh>>;

await buildLibraries(async (given, [swipl]) => {
  if (!swipl) throw new Error("usage: libraries.ts <given.json> <out-dir> <swipl-dir>");
  // The world of a worker, as much of it as SWI-Prolog's loader asks for: no Node.js.
  Object.assign(globalThis, {
    process: undefined,
    self: globalThis,
    location: new URL("blob:null/worker"),
    fetch: async (path: string) => new Response(readFileSync(join(swipl, path))),
    importScripts: (path: string) =>
      runInThisContext(readFileSync(join(swipl, path), "utf8"), { filename: path }),
  });
  const runner = readFileSync(join(import.meta.dirname, "runner.pl"), "utf8");
  await boot(runner);

  const all = [
    ...given.libraries.map(readPack),
    ...given.sources.map(({ name, modules = {} }) => ({
      name,
      version: undefined,
      licence: undefined,
      files: new Map(
        Object.entries(modules).map(([module, path]) => [`${module}.pl`, readText(name, path)]),
      ),
    })),
  ].map((l) => ({
    ...l,
    modules: [...l.files]
      .filter(([, text]) => isModule(text))
      .map(([path]) => path.replace(/\.pl$/, "")),
  }));
  const texts = Object.fromEntries(
    all.flatMap((l) => [...l.files].map(([path, text]) => [`${SITE}/${path}`, text])),
  );
  const names = all.flatMap((l) => l.modules).join(" ");
  const place = `:- pg_playground:site('${SITE}', '${names}').\n`;

  const compiled = new Map<string, Uint8Array>();
  for (const { name, modules } of all) {
    if (modules.length === 0)
      throw new Refused(
        name,
        "it has no module file, which starts with `:- module(Name, Exports).`",
      );
    for (const module of modules) {
      const own = await wrong(
        `:- absolute_file_name(library(${quoted(module)}), _, [file_type(prolog), access(read), file_errors(fail)]) -> throw(there) ; true.\n`,
        {},
      );
      if (own !== undefined)
        throw new Refused(name, `SWI-Prolog has a library(${module}) of its own`);
      const file = `${SITE}/${module}`;
      const why = await wrong(`${place}:- qcompile(${quoted(file)}).\n`, texts, (instance) =>
        compiled.set(`${module}.qlf`, instance.read(`${file}.qlf`).slice()),
      );
      if (why !== undefined) throw new Refused(name, `library(${module}) does not load: ${why}`);
    }
  }
  // As a page has them: the compiled files alone.
  const images = Object.fromEntries(
    [...compiled].map(([path, bytes]) => [`${SITE}/${path}`, bytes]),
  );
  for (const { name, modules } of all)
    for (const module of modules) {
      const why = await wrong(`${place}:- use_module(library(${quoted(module)})).\n`, images);
      if (why !== undefined) throw new Refused(name, `library(${module}) does not load: ${why}`);
    }
  return all.map(({ name, version, licence, modules }) => ({
    name,
    version,
    licence,
    modules,
    files: {
      ".pack": pack(
        modules.map((module) => [`${module}.qlf`, compiled.get(`${module}.qlf`) as Uint8Array]),
      ),
    },
  }));
});

/** A name as a quoted atom. */
function quoted(name: string): string {
  return `'${name.replace(/['\\]/g, "\\$&")}'`;
}
