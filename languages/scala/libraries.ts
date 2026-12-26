/**
 * Makes the site's libraries for the Scala package (docs/plan.md L62). Run by
 * modules/languages/scala.nix:
 *
 *   node languages/scala/libraries.ts <given.json> <out-dir> <scala-workers>
 *
 * A published library is a directory of jars as Maven Central has them, the library's and those
 * it needs, or one jar. Of each come two files: `<name>.jar`, what a program compiles against, and
 * `<name>-ir.zip`, the Scala.js code it is linked with (./jar.ts). A source is a file or a directory
 * of Scala: its text goes into the package, and the package's own compiler has to take it here.
 */
import { globSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildLibraries,
  type Given,
  type Made,
  named,
  readText,
  Refused,
} from "../libraries-build.ts";
import { type Licence, licenceIn, word } from "../licences.ts";
import type { SourceFile } from "./compiler.ts";
import { packagesOf, readZip, split, tastyVersion, writeZip } from "./jar.ts";

const TASTY = ".tasty";
const compare = new Intl.Collator("en", { numeric: true }).compare;

/** A jar of a published library. */
interface Jar {
  /** Maven's `group:artifact`, or the file's name. */
  id: string;
  name: string;
  version?: string;
  files: Map<string, Uint8Array>;
  licence: Licence;
  neededBy?: string;
}

/** `com/lihaoyi/fansi_sjs1_3/0.5.1/fansi_sjs1_3-0.5.1.jar`, as Maven's repositories lay files out. */
const MAVEN = /^(.+)\/([^/]+)\/([^/]+)\/\2-\3\.jar$/;

function jarsOf(library: Given["libraries"][number]): Jar[] {
  const alone = statSync(library.path).isFile();
  const root = alone ? dirname(library.path) : library.path;
  const paths = alone ? [basename(library.path)] : globSync("**/*.jar", { cwd: root }).sort();
  if (paths.length === 0) throw new Refused(library.name, "it holds no jar");
  return paths.map((path) => {
    const [, group, artifact, version] = MAVEN.exec(path) ?? [];
    const own = artifact ?? library.name;
    const name = own.replace(/_sjs1_(3|2\.13)$/, "");
    let files: Map<string, Uint8Array>;
    try {
      files = readZip(readFileSync(join(root, path)));
    } catch (error) {
      throw new Refused(library.name, `${path}: ${(error as Error).message}`);
    }
    const pom = join(root, path.replace(/\.jar$/, ".pom"));
    const said = globSync(pom).length > 0 ? readFileSync(pom, "utf8") : "";
    const licences = [...said.matchAll(/<license>\s*<name>\s*(.*?)\s*<\/name>/gs)].map(
      ([, name = ""]) => name,
    );
    const texts = [...files].filter(([file]) => /^(META-INF\/)?LICEN[CS]E[^/]*$/i.test(file));
    const text = texts.map(([, data]) => new TextDecoder().decode(data).trim()).join("\n\n");
    const names = licences.length > 0 ? licences : library.license;
    // Beside a jar alone are no files of its own.
    const at = alone ? word(names) : licenceIn(root, names);
    return {
      id: group === undefined ? own : `${group}:${artifact}`,
      name,
      ...(version === undefined ? {} : { version }),
      files,
      licence: { ...at, ...(text === "" ? {} : { text }) },
      ...(name === library.name ? {} : { neededBy: library.name }),
    };
  });
}

/** Each library once: of two versions the newer, as Scala's build tools take it. */
function once(jars: readonly Jar[]): Jar[] {
  const chosen = new Map<string, Jar>();
  for (const jar of jars) {
    const other = chosen.get(jar.id);
    const newer = !other || compare(jar.version ?? "", other.version ?? "") > 0;
    if (other && other.version !== jar.version)
      console.log(
        `scala: ${jar.name}: of ${other.version} and ${jar.version}, asked for by ${other.neededBy ?? "the site"} and ${jar.neededBy ?? "the site"}, the newer`,
      );
    // One that the site names keeps its place, and is no one's need.
    if (newer) chosen.set(jar.id, jar);
  }
  return [...chosen.values()];
}

/** Stops at a jar that this compiler cannot read, or that a page cannot run. */
function check(jar: Jar, newest: readonly [number, number], scala: string): void {
  const name = named(jar);
  const paths = [...jar.files.keys()];
  const needs = paths.find((path) => /^(JS|NPM)_DEPENDENCIES$/.test(path));
  if (needs !== undefined)
    throw new Refused(
      name,
      `it needs JavaScript from npm (its ${needs}), which no page of a playground has`,
    );
  if (jar.neededBy === undefined && !paths.some((path) => path.endsWith(".sjsir")))
    throw new Refused(name, "it has no Scala.js code (.sjsir): it is made for the JVM alone");
  for (const [path, data] of jar.files) {
    if (!path.endsWith(TASTY)) continue;
    const [major, minor] = tastyVersion(data);
    if (major !== newest[0] || minor > newest[1])
      throw new Refused(
        name,
        `it was made by Scala ${major - 25}.${minor}, and the playground has ${scala}`,
      );
  }
}

/** Whether a TASTy file defines macros: it names the type of what they work with. */
const definesMacros = (tasty: Uint8Array) => Buffer.from(tasty).includes("Quotes");

/** Where a program starts: a page has one, its own. */
const MAIN = /^\s*@main\b|\bdef main\s*\(\s*\w+\s*:\s*Array\[String\]/m;

/** The files of the site's own code, by the paths that the compiler's messages have. */
function sourceFiles({ name, path = "" }: Given["sources"][number]): SourceFile[] {
  const alone = statSync(path).isFile();
  const files = alone ? [path] : globSync("**/*.scala", { cwd: path }).map((f) => join(path, f));
  if (files.length === 0 || !files.every((file) => file.endsWith(".scala")))
    throw new Refused(name, "it is no file and no directory of Scala (.scala)");
  return files.sort().map((file) => {
    const at = alone ? `${name}.scala` : `${name}/${relative(path, file)}`;
    const content = readText(name, file);
    if (MAIN.test(content))
      throw new Refused(name, `${at} has a main method, and a playground runs the program's`);
    return { path: at, content };
  });
}

/** The package that a file declares, by the clauses it starts with. */
const packageOf = (library: string) => (file: SourceFile) => {
  const code = file.content.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
  const [clauses = ""] = /^(?:\s*package\s+(?!object\b)[\w.`]+[;:{]?)*/.exec(code) ?? [];
  const names = [...clauses.matchAll(/package\s+([\w.`]+)/g)].map(([, name]) => name);
  if (names.length === 0)
    throw new Refused(library, `${file.path} has no package clause, by which a program imports it`);
  return names.join(".");
};

/** The package's compiler, in the world that a page's worker has: it reads `files` by their paths. */
async function compilerWith(directory: string, files: ReadonlyMap<string, Uint8Array>) {
  Object.assign(globalThis, {
    playground: { url: (path: string) => pathToFileURL(join(directory, path)).href },
    addEventListener: () => {},
    postMessage: () => {},
    fetch: async (path: string) =>
      new Response(Uint8Array.from(files.get(path) ?? readFileSync(join(directory, path)))),
  });
  const { load } = await import("./compiler.ts");
  return load([...files.keys()]);
}

await buildLibraries(async ({ libraries, sources }, [directory]) => {
  if (!directory) throw new Error("usage: libraries.ts <given.json> <out-dir> <scala-workers>");
  const { compilerVersion: scala } = JSON.parse(
    readFileSync(join(directory, "scala-compiler.json"), "utf8"),
  ) as { compilerVersion: string };
  const standard = readZip(readFileSync(join(directory, "scala-library.jar")));
  const newest = tastyVersion(standard.get("scala/Option.tasty") ?? new Uint8Array());

  const made: Made[] = [];
  const types = new Map<string, Uint8Array>();
  const known = new Set<string>();
  const add = (
    name: string,
    all: ReadonlyMap<string, Uint8Array>,
    more: { version?: string | undefined; licence?: Licence },
  ) => {
    const parts = split(all);
    // Two libraries may share a package: the first names it.
    const packages = packagesOf(parts.types.keys()).filter((p) => !known.has(p));
    const definitions = [...parts.types.keys()]
      .filter((path) => !/[$]/.test(path))
      .map((path) => path.replace(/\.\w+$/, "").replaceAll("/", "."));
    const modules = packages.length > 0 ? packages : definitions;
    for (const module of modules) known.add(module);
    const jar = writeZip(parts.types);
    types.set(`libraries/${name}.jar`, jar);
    made.push({ name, modules, files: { ".jar": jar, "-ir.zip": writeZip(parts.code) }, ...more });
    const macros = [...parts.types].filter(([, data]) => definesMacros(data)).length;
    if (macros > 0)
      console.log(
        `scala: ${name}: ${macros} of its ${parts.types.size} files define macros, which do not run in a playground: the compiler says so where a program uses one`,
      );
  };
  for (const jar of once(libraries.flatMap(jarsOf))) {
    check(jar, newest, scala);
    // Some publish a jar without anything, for what it needs.
    if (split(jar.files).types.size > 0)
      add(jar.name, jar.files, { version: jar.version, licence: jar.licence });
  }

  // One compile for all: it reads every library, and the site's own code may use each other's.
  const own = sources.map((source) => ({ name: source.name, files: sourceFiles(source) }));
  const compiler = await compilerWith(directory, types);
  const packages = made.flatMap((m) => m.modules.map((module) => ({ name: m.name, module })));
  const imports = packages.map(({ module }) => `import ${path(module)}\n`);
  const compiled = await compiler.compile([
    { path: "Imports.scala", content: imports.join("") },
    ...own.flatMap(({ files }) => files),
  ]);
  if (!compiled.ok) {
    const error = compiled.diagnostics.find((d) => d.severity === "error");
    const { name } = own.find(({ files }) => files.some((f) => f.path === error?.file)) ??
      packages[error?.line ?? 0] ?? { name: "the libraries" };
    const line = (error?.line ?? 0) + 1;
    const place = error?.file && error.file !== "Imports.scala" ? `${error.file}:${line}: ` : "";
    throw new Refused(name, `${place}${error?.message ?? compiled.log.join("\n")}`);
  }
  return [
    ...made,
    ...own.map(({ name, files }) => ({
      name,
      modules: [...new Set(files.map(packageOf(name)))],
      files: { ".json": JSON.stringify(files) },
    })),
  ];
});

/** What an import of a package takes: a definition alone, or all of a package. */
function path(module: string): string {
  const parts = module
    .split(".")
    .map((part) => (/^[A-Za-z_]\w*$/.test(part) ? part : `\`${part}\``));
  return `${parts.join(".")}${/^[A-Z]/.test(module.split(".").at(-1) ?? "") ? "" : ".*"}`;
}
