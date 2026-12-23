/**
 * Makes the site's libraries for the Ruby package (docs/plan.md L61, L62): gems, and the site's own
 * code. Run by modules/languages/ruby.nix:
 *
 *   node languages/ruby/libraries.ts <given.json> <out-dir> <ruby.wasm> <bundles-dir> <ruby>
 *
 * The package's own Ruby loads each once, so one that a page's Ruby cannot load stops the build: a
 * gem with a C extension, unless it does without. `<ruby>` is the same release for this machine,
 * which reads the specifications (./gemspec.rb) and writes the signatures (./signatures.rb).
 */
import { execFileSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Directory, type Inode } from "@bjorn3/browser_wasi_shim";
import {
  buildLibraries,
  type Given,
  type Made,
  licenceOf,
  named,
  Refused,
} from "../libraries-build.ts";
import { pack } from "../pack.ts";
import { addFiles, type Bundle, readFile, runProgram, Trap } from "./engine.ts";
import { startServer } from "./server.ts";
import { SIGNATURES, type SiteLibrary, siteOf } from "./site.ts";

const here = (name: string) => join(import.meta.dirname, name);

/** Where RubyGems installs a gem, and where Ruby looks for what is this machine's own. */
const GEMS = "usr/lib/ruby/gems/4.0.0/gems";
const SITE_RUBY = "usr/lib/ruby/site_ruby/4.0.0";

/** What ./gemspec.rb tells of a gem. */
type Spec =
  | { error: string }
  | {
      name: string;
      version: string;
      licenses: string[];
      paths: string[];
      extensions: string[];
      root: string;
    };

interface Library {
  /** Its name for the reader of the build's log, and for the list. */
  called: string;
  name: string;
  version?: string;
  paths: string[];
  files: Map<string, Uint8Array>;
  /** What a program loads it by, and every file it can `require`. */
  modules: string[];
  features: string[];
  /** The Ruby files, for the signatures; or the signatures it brings. */
  ruby: string[];
  signatures?: string;
  /** Its C extension, if it has one. */
  extension?: string | undefined;
  /** The gem that asked for it; the site did not. */
  neededBy?: string | undefined;
  licence?: ReturnType<typeof licenceOf>;
}

/** A gem: the files a program can load, and those they read. */
function readGem(library: Given["libraries"][number], spec: Spec | null): Library {
  const called = named(library);
  if (spec === null)
    throw new Refused(called, "it is no gem: it has no specification, a .gemspec file");
  if ("error" in spec) throw new Refused(called, spec.error);
  const { name, version, paths, extensions, root } = spec;
  const place = `${GEMS}/${name}-${version}`;
  const list = globSync([...paths.map((path) => `${path}/**/*`), "data/**/*", "VERSION"], {
    cwd: root,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && !/\.(so|o|bundle|jar)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1))
    .sort();
  // What a gem is loaded by: a file of its name, else those at the top.
  const features = paths.flatMap((path) =>
    list
      .filter((file) => file.startsWith(`${path}/`) && file.endsWith(".rb"))
      .map((file) => file.slice(path.length + 1, -3)),
  );
  const main = [name, name.replaceAll("-", "/")].find((feature) => features.includes(feature));
  const top = features.filter((feature) => !feature.includes("/"));
  const signatures = globSync("sig/**/*.rbs", { cwd: root }).sort();
  return {
    called: library.neededBy === undefined ? name : named({ ...library, name }),
    name,
    version,
    paths: paths.map((path) => `${place}/${path}`),
    files: new Map(list.map((file) => [`${place}/${file}`, readFileSync(join(root, file))])),
    modules: main !== undefined ? [main] : top.length > 0 ? top : features,
    features,
    ruby: list.filter((file) => file.endsWith(".rb")).map((file) => join(root, file)),
    ...(signatures.length === 0
      ? {}
      : { signatures: signatures.map((s) => readFileSync(join(root, s), "utf8")).join("\n") }),
    extension: extensions[0],
    neededBy: library.neededBy,
    // A gem's own word: RubyGems has a list, and does not say whether all hold or one can be chosen.
    licence: licenceOf({
      ...library,
      source: root,
      ...(spec.licenses.length === 0 ? {} : { license: spec.licenses.join(", ") }),
    }),
  };
}

await buildLibraries(async ({ libraries, sources }, [wasm, bundles, ruby]) => {
  if (!wasm || !bundles || !ruby)
    throw new Error("usage: libraries.ts <given.json> <out-dir> <ruby.wasm> <bundles-dir> <ruby>");
  const native = <T>(script: string, args: string[], input = ""): T =>
    JSON.parse(
      execFileSync(ruby, [here(script), ...args], {
        encoding: "utf8",
        input,
        maxBuffer: 1 << 28,
        stdio: ["pipe", "pipe", "inherit"],
      }),
    ) as T;
  const bundle = (name: string) => JSON.parse(readFileSync(join(bundles, name), "utf8")) as Bundle;
  const module = await WebAssembly.compile(readFileSync(wasm));
  const own = bundle("ruby-lib.json");

  /** What Ruby says against `require`, run as a page runs a program; nothing if it can. */
  const wrong = (feature: string, from: readonly Library[]): string | undefined => {
    const root = new Map<string, Inode>([["tmp", new Directory(new Map())]]);
    addFiles(root, own);
    for (const { files } of from) addFiles(root, Object.fromEntries(files));
    addFiles(root, {
      "playground/run.rb": readFileSync(here("run.rb"), "utf8"),
      "playground/place.rb": readFileSync(here("place.rb"), "utf8"),
      "main.rb": `begin
  require ARGV[0]
rescue ScriptError, StandardError, SystemStackError => error
  File.write("/playground/why", [error.message.lines.first&.chomp, *error.backtrace&.first(1)].join(" at "))
end
`,
    });
    const options = from.flatMap(({ paths }) => paths.map((path) => `-I/${path}`));
    let said = "";
    const decoder = new TextDecoder();
    try {
      const code = runProgram(
        module,
        root,
        ["--disable=gems", ...options, "-r/playground/run.rb", "main.rb", feature],
        "",
        {
          write: (stream, bytes) => {
            if (stream === "stderr") said += decoder.decode(bytes, { stream: true });
          },
        },
      );
      const why = readFile(root, "playground/why")
        ?.replaceAll(`/${GEMS}/`, "")
        .replaceAll(`/${SITE_RUBY}/`, "");
      return why ?? (code === 0 ? undefined : said || `Ruby ended with status ${code}`);
    } catch (error) {
      if (error instanceof Trap) return "Ruby stopped";
      throw error;
    }
  };

  const specs =
    libraries.length === 0
      ? []
      : native<(Spec | null)[]>(
          "gemspec.rb",
          libraries.map((library) => library.path),
        );
  // What another needs comes first: the one that needs it is loaded with it.
  const gems = libraries.map((library, n) => readGem(library, specs[n] ?? null)).reverse();
  const all: Library[] = [];
  for (const gem of gems) {
    const { called, modules, extension, neededBy } = gem;
    if (modules.length === 0) throw new Refused(called, "it has no Ruby file that `require` finds");
    const [there] = modules.filter((feature) => wrong(feature, []) === undefined);
    if (there !== undefined) {
      if (neededBy !== undefined) continue;
      throw new Refused(called, `Ruby has ${there} of its own here`);
    }
    for (const feature of modules) {
      const why = wrong(feature, [...all, gem]);
      if (why === undefined) continue;
      const reason =
        extension === undefined
          ? `\`require "${feature}"\` fails: ${why}`
          : `it has a C part (${extension}), which the Ruby of a page cannot load`;
      // The gem that names it may use it only at times, or not here.
      if (neededBy === undefined) throw new Refused(called, reason);
      console.log(`ruby: ${called} is left out: ${reason}`);
      gem.modules = [];
      break;
    }
    if (gem.modules.length > 0) all.push(gem);
  }
  all.reverse();

  const mine = sources.map(({ name, modules = {} }): Library => {
    const files = Object.entries(modules);
    return {
      called: name,
      name,
      paths: [],
      files: new Map(
        files.map(([feature, path]) => [`${SITE_RUBY}/${feature}.rb`, readFileSync(path)]),
      ),
      modules: files.map(([feature]) => feature),
      features: files.map(([feature]) => feature),
      ruby: files.map(([, path]) => path),
    };
  });
  for (const { called, modules } of mine)
    for (const feature of modules) {
      const why = wrong(feature, [...all, ...mine]);
      if (why !== undefined) throw new Refused(called, `\`require "${feature}"\` fails: ${why}`);
    }

  const every = [...all, ...mine];
  const written = native<string[]>(
    "signatures.rb",
    [],
    JSON.stringify(every.map((library) => library.ruby)),
  );
  /**
   * The signatures lie in RBS under a library's name. A program may load it by another, and that of
   * several (`tty/table`, `tty/color`): the first part of each path is then a library of RBS that
   * needs them.
   */
  const needs = new Map<string, Set<string>>();
  for (const { name, features } of every)
    for (const feature of features) {
      const [first = feature] = feature.split("/");
      needs.set(first, (needs.get(first) ?? new Set()).add(name));
    }
  const signaturesOf = ({ name }: Library, text: string): Bundle => ({
    [`${SIGNATURES}${name}/0/${name}.site.rbs`]: text,
    ...Object.fromEntries(
      [...needs]
        .filter(([first, names]) => [...names][0] === name && !(names.size === 1 && first === name))
        .map(([first, names]) => [
          `${SIGNATURES}${first}/0/manifest.yaml`,
          JSON.stringify({
            dependencies: [...names].filter((n) => n !== first).map((n) => ({ name: n })),
          }),
        ]),
    ),
  });
  const types = [bundle("ruby-types.json"), bundle("ruby-docs.json")];
  /** Whether the editor's server starts with these signatures. */
  const starts = async (added: Bundle[]) => {
    const server = startServer({
      module,
      script: readFileSync(here("server.rb"), "utf8"),
      library: own,
      site: siteOf([], [], []),
      types: async () => [...types, ...added],
    });
    try {
      await server.typed("version");
      return undefined;
    } catch (error) {
      return (error as Error).message.split("\n")[0];
    }
  };
  let signatures = every.map((library, n) =>
    signaturesOf(library, library.signatures ?? written[n] ?? ""),
  );
  if ((await starts(signatures)) !== undefined) {
    // One of them is at fault: they are tried one by one, with the written ones instead of a gem's own.
    const good: Bundle[] = [];
    for (const [n, library] of every.entries()) {
      let why: string | undefined;
      for (const text of new Set([library.signatures ?? "", written[n] ?? "", ""])) {
        const next = signaturesOf(library, text);
        const against = await starts([...good, next]);
        if (against === undefined) {
          good.push(next);
          break;
        }
        why = against;
      }
      if (good.length === n) throw new Error(`the editor's server does not start: ${why}`);
      if (good[n]?.[`${SIGNATURES}${library.name}/0/${library.name}.site.rbs`] === "")
        console.log(`ruby: ${library.called}: the editor does not know its types: ${why}`);
    }
    signatures = good;
  }

  return every.map((library, n): Made => {
    const encoder = new TextEncoder();
    const held: SiteLibrary = { paths: library.paths };
    return {
      name: library.name,
      version: library.version,
      modules: library.modules,
      files: {
        ".json": JSON.stringify(held),
        ".pack": pack([
          ...library.files,
          ...Object.entries(signatures[n] ?? {}).map(
            ([path, text]) => [path, encoder.encode(text)] as const,
          ),
        ]),
      },
      licence: library.licence,
    };
  });
});
