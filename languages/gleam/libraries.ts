/**
 * Makes the site's libraries for the Gleam package (docs/plan.md L61, L62): packages from Hex, and
 * the site's own code. Run by modules/languages/gleam.nix:
 *
 *   node languages/gleam/libraries.ts <given.json> <out-dir> <glue.js> <module.wasm> <stdlib-dir>
 *
 * The compiler that the workers use compiles each package to JavaScript, as `gleam build` does with
 * a dependency, and the bundler joins its modules with the package's own `.mjs` files (./link.ts).
 * What imports a module of Node.js or npm, or is Erlang's alone, stops the build, as does a package
 * that does not load without them.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { build, type Plugin } from "vite";
import {
  buildLibraries,
  type Given,
  licenceOf,
  type Made,
  named,
  Refused,
  readText,
} from "../libraries-build.ts";
import { stdlibSources } from "./compiler.ts";
import { createLinker, exportName, type Namespace, SCHEME } from "./link.ts";
import { type GleamPackage, inOrder } from "./packages.ts";

/** A module as the compiler answers it (compiler/src/lib.rs). */
interface Module {
  name: string;
  internal: boolean;
  functions: number;
  erlang_only: string[];
  javascript: string;
}

/** What a `gleam.toml` says. */
interface Described {
  name: string;
  version: string;
  licences: string[];
  requirements: string[];
  other_stdlib?: string;
}

interface Bindings {
  load_stdlib(sources: string, codegen: boolean): string;
  load_library(gleamToml: string, sources: string, codegen: boolean): string;
  describe(gleamToml: string, stdlib: string): string;
}

/** A package before it is compiled. */
interface Read extends GleamPackage {
  /** What the messages call it, and the list of what is there. */
  label: string;
  title: string;
  /** Its JavaScript by path below `src/`. */
  scripts: Record<string, string>;
  licence?: Made["licence"];
}

const work = mkdtempSync(join(tmpdir(), "gleam-libraries-"));
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(work, path)), { recursive: true });
  writeFileSync(join(work, path), text);
  return join(work, path);
};

/** The files below `directory` that end so, by their paths there. */
const below = (directory: string, end: string): string[] =>
  readdirSync(directory, { recursive: true })
    .map(String)
    .filter((path) => path.endsWith(end) && statSync(join(directory, path)).isFile())
    .sort();

const texts = (of: string, directory: string, end: string, prefix = "") =>
  Object.fromEntries(
    below(directory, end).map((path) => [prefix + path, readText(of, join(directory, path))]),
  );

const imports = (text: string) =>
  [...text.matchAll(/^\s*import\s+([\w/]+)/gm)].map(([, module = ""]) => module);

/** Gleam's report as one line, `polite.gleam:3:7: Type mismatch`, and what it says of it. */
function report(error: unknown): string {
  const text = String(error).trim();
  const [, title, path, line, column] =
    /^error: (.+)\n\s*┌─ \/package\/src\/(.+?):(\d+):(\d+)$/m.exec(text) ?? [];
  return title === undefined ? text : `${path}:${line}:${column}: ${title}\n${text}`;
}

/** How many modules `loads` made. */
let loaded = 0;

/** Whether a module's name is one of Gleam's. */
const NAME = /^[a-z][a-z0-9_]*(\/[a-z][a-z0-9_]*)*$/;

await buildLibraries(async (given: Given, [glue, wasm, stdlib]: string[]) => {
  if (!glue || !wasm || !stdlib) throw new Error("usage: libraries.ts … <glue> <wasm> <stdlib>");
  const wasm_bindgen = new Function(
    `${readFileSync(glue, "utf8")}\nreturn wasm_bindgen;`,
  )() as ((init: { module_or_path: Uint8Array }) => Promise<unknown>) & Bindings;
  await wasm_bindgen({ module_or_path: readFileSync(wasm) });
  const project = JSON.parse(readFileSync(join(stdlib, "project.json"), "utf8")) as Record<
    string,
    string
  >;
  const [, version = ""] =
    /^version = "(.+)"$/m.exec(project["build/packages/gleam_stdlib/gleam.toml"] ?? "") ?? [];
  const standard = stdlibSources(project);
  wasm_bindgen.load_stdlib(JSON.stringify(standard), false);

  const describe = (label: string, toml: string): Described => {
    try {
      return JSON.parse(wasm_bindgen.describe(toml, version)) as Described;
    } catch (error) {
      throw new Refused(label, `its gleam.toml: ${String(error)}`);
    }
  };

  /** The Gleam package in `directory`. */
  const readPackage = (label: string, directory: string): Read & Described => {
    const toml = readText(label, join(directory, "gleam.toml"));
    const said = describe(label, toml);
    if (said.other_stdlib !== undefined)
      throw new Refused(
        label,
        `it needs gleam_stdlib ${said.other_stdlib}, and the playground has ${version}`,
      );
    const src = join(directory, "src");
    if (!existsSync(src)) throw new Refused(label, "it has no src directory");
    return {
      ...said,
      label,
      title: said.name,
      toml,
      sources: texts(label, src, ".gleam"),
      scripts: texts(label, src, ".mjs"),
    };
  };

  const libraries = given.libraries.map((library): Read => {
    const { checksum } = library as { checksum?: string };
    const read = readPackage(named(library), library.path);
    return {
      ...read,
      ...(checksum === undefined ? {} : { checksum }),
      licence: licenceOf({
        ...(read.licences.length > 0 ? { license: read.licences.join(" AND ") } : {}),
        ...library,
      }),
    };
  });

  const own = given.sources.map(({ name, path = "" }): Read => {
    if (statSync(path).isDirectory() && existsSync(join(path, "gleam.toml")))
      return { ...readPackage(name, path), title: name };
    const directory = statSync(path).isDirectory();
    return {
      label: name,
      title: name,
      name: name.replaceAll("/", "_"),
      version: "1.0.0",
      requirements: [],
      toml: "",
      sources: directory
        ? texts(name, path, ".gleam", `${name}/`)
        : { [`${name}.gleam`]: readText(name, path) },
      scripts: directory ? texts(name, path, ".mjs", `${name}/`) : {},
    };
  });

  const every = [...libraries, ...own];
  const owners = new Map<string, Read>();
  for (const one of every) {
    if (every.some((other) => other !== one && other.name === one.name))
      throw new Refused(one.label, `there are two packages with the name ${one.name}`);
    for (const path of Object.keys(one.sources)) {
      const module = path.replace(/\.gleam$/, "");
      const owner = owners.get(module);
      const taken =
        module === "main"
          ? "the program itself is"
          : `${module}.gleam` in standard
            ? "the standard library has"
            : owner && `${owner.label} has`;
      if (taken)
        throw new Refused(one.label, `${taken} the module ${module}, and a name means one`);
      if (!NAME.test(module))
        throw new Refused(
          one.label,
          `${module} is no name of a module: Gleam's are small letters, digits and _, from a letter on`,
        );
      owners.set(module, one);
    }
  }
  // The site's own code needs what it imports; one with a gleam.toml has said so.
  for (const one of own) {
    if (one.toml !== "") {
      const missing = one.requirements.find((n) => !every.some((other) => other.name === n));
      if (missing !== undefined)
        throw new Refused(one.label, `it needs ${missing}, which is none of the libraries here`);
      continue;
    }
    const needed = Object.values(one.sources)
      .flatMap(imports)
      .map((module) => owners.get(module)?.name);
    one.requirements = [...new Set(needed)].filter(
      (n) => n !== undefined && n !== one.name,
    ) as string[];
    one.toml = [
      `name = "${one.name}"`,
      `version = "${one.version}"`,
      "",
      "[dependencies]",
      ...["gleam_stdlib", ...one.requirements].map((n) => `${n} = ">= 0.0.0"`),
      "",
    ].join("\n");
  }
  // A package that is only for Erlang is not here, and Gleam needs it for that alone.
  for (const one of every)
    one.requirements = one.requirements.filter((n) => every.some((other) => other.name === n));

  const bundles = new Map<string, string>();
  const link = createLinker({
    make: (text) => ({
      url: pathToFileURL(write(`loaded/${bundles.size}-${++loaded}.mjs`, text)).href,
      dispose: () => {},
    }),
    load: (url) => import(url) as Promise<Namespace>,
    standard: pathToFileURL(join(stdlib, "stdlib.mjs")).href,
    bundle: (name) => {
      const text = bundles.get(name);
      return text === undefined ? undefined : Promise.resolve(text);
    },
  });

  const compiled = new Map<Read, Module[]>();
  for (const one of ordered(every)) {
    let modules: Module[];
    try {
      modules = JSON.parse(
        wasm_bindgen.load_library(one.toml, JSON.stringify(one.sources), true),
      ) as Module[];
    } catch (error) {
      throw new Refused(one.label, report(error));
    }
    const count = (of: (m: Module) => number) => modules.reduce((sum, m) => sum + of(m), 0);
    const functions = count((m) => m.functions);
    const erlang = count((m) => m.erlang_only.length);
    if (functions > 0 && erlang === functions)
      throw new Refused(one.label, "it is for Erlang alone: no function has code for JavaScript");
    if (erlang > 0)
      console.log(
        `${given.language}: ${one.label}: ${erlang} of its ${functions} functions are for Erlang alone, and Gleam says so where a program uses one`,
      );
    compiled.set(one, modules);
    bundles.set(one.name, await bundle(one, modules));
    await loads(one, modules);
  }

  /** Whether each module loads as it does in a worker, without what only Node.js has. */
  async function loads(one: Read, modules: Module[]): Promise<void> {
    const hidden = (["process", "Buffer", "global"] as const).map(
      (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
    );
    const program = modules.map(
      ({ name }, i) => `import * as m${i} from "../${one.name}/${name}.mjs";\n`,
    );
    try {
      for (const [name] of hidden) Reflect.deleteProperty(globalThis, name);
      const { module } = await link(program.join(""));
      await module;
    } catch (error) {
      throw new Refused(one.label, `it does not load: ${(error as Error).message}`);
    } finally {
      for (const [name, was] of hidden) if (was) Object.defineProperty(globalThis, name, was);
    }
  }

  return every.map(
    (one): Made => ({
      name: one.title,
      ...(one.licence === undefined ? {} : { version: one.version, licence: one.licence }),
      modules: (compiled.get(one) ?? []).filter((m) => !m.internal).map((m) => m.name),
      files: {
        ".json": JSON.stringify({
          name: one.name,
          version: one.version,
          requirements: one.requirements,
          ...(one.checksum === undefined ? {} : { checksum: one.checksum }),
          toml: one.toml,
          sources: one.sources,
        } satisfies GleamPackage),
        ".mjs": bundles.get(one.name) as string,
      },
    }),
  );
});

function ordered(every: Read[]): Read[] {
  try {
    return inOrder(every);
  } catch (error) {
    const [, name = "", reason = ""] = /^(\w+): (.*)$/.exec((error as Error).message) ?? [];
    throw new Refused(name, reason);
  }
}

/** The package's JavaScript as one module; an import of another package is `gleam:<package>/…`. */
async function bundle(one: Read, modules: Module[]): Promise<string> {
  const root = join(work, one.name);
  for (const { name, javascript } of modules) write(`${one.name}/${name}.mjs`, javascript);
  for (const [path, text] of Object.entries(one.scripts)) write(`${one.name}/${path}`, text);
  // Its own JavaScript that its modules import, which another package's may import too.
  const called = Object.keys(one.scripts).filter((path) =>
    modules.some(({ name, javascript }) =>
      [...javascript.matchAll(/^import\b[^;"]*?"(\.[^"]+)"/gm)].some(
        ([, specifier = ""]) => join(dirname(name), specifier) === path,
      ),
    ),
  );
  const entry = write(
    `${one.name}.entry.mjs`,
    [...modules.map(({ name }) => `${name}.mjs`), ...called]
      .map((path) => `export * as ${exportName(path)} from "./${one.name}/${path}";\n`)
      .join(""),
  );

  let refusal: Refused | undefined;
  const refuse = (reason: string) => {
    refusal ??= new Refused(one.label, reason);
    return refusal;
  };
  const plugin: Plugin = {
    name: "gleam-packages",
    enforce: "pre",
    resolveId(id, importer, options) {
      if (importer === undefined) return null;
      const from = relative(root, importer);
      if (!id.startsWith(".")) {
        // An import() may be for another place than a browser, and says when it finds nothing.
        if ((options as { kind?: string }).kind === "dynamic-import") return { id, external: true };
        throw refuse(`${from} imports ${id}, which only Node.js or npm has`);
      }
      const path = relative(root, join(dirname(importer), id));
      if (path === "gleam.mjs" || path === "../prelude.mjs")
        return { id: `${SCHEME}gleam_stdlib/gleam.mjs`, external: true };
      if (path.startsWith("../")) {
        // The entry is beside the package.
        if (importer === entry) return null;
        const [name = ""] = path.slice(3).split("/");
        if (name !== "gleam_stdlib" && !one.requirements.includes(name))
          throw refuse(`${from} imports ${id}, of a package that it does not depend on`);
        return { id: SCHEME + path.slice(3), external: true };
      }
      if (!existsSync(join(root, path)))
        throw refuse(`${from} imports ${id}, which it does not have`);
      return join(root, path);
    },
  };
  try {
    const built = await build({
      configFile: false,
      resolve: { preserveSymlinks: true },
      logLevel: "silent",
      plugins: [plugin],
      build: {
        write: false,
        minify: false,
        target: "es2022",
        lib: { entry, formats: ["es"], fileName: () => "library.mjs" },
        rolldownOptions: { output: { codeSplitting: false, keepNames: true } },
      },
    });
    const [output] = [built].flat() as { output: { type: string; code?: string }[] }[];
    const chunks = (output?.output ?? []).filter((o) => o.type === "chunk");
    if (chunks.length !== 1) throw new Error(`${one.name}: ${chunks.length} chunks, and not one`);
    return chunks[0]?.code as string;
  } catch (error) {
    if (refusal) throw refusal;
    throw new Refused(one.label, (error as Error).message.trim());
  }
}
