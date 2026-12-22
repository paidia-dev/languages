/**
 * Gleam's packages in the playground: the standard library, and those a site added (docs/plan.md
 * L62). Each of a site's is two files of the package's, which ./libraries.ts makes when it is built:
 * `libraries/<name>.json`, a `GleamPackage`, whose sources the compiler and the language server
 * analyse, and `libraries/<name>.mjs`, its JavaScript as one module (./link.ts).
 */
import { available, listLibraries } from "../libraries.ts";

export interface GleamPackage {
  name: string;
  version: string;
  /** The packages it depends on, but the standard library. */
  requirements: string[];
  /** The SHA-256 of its archive on Hex, as a manifest has it; the site's own code has none. */
  checksum?: string;
  /** Its `gleam.toml`. */
  toml: string;
  /** Its Gleam modules, by path below `src/`. */
  sources: Record<string, string>;
}

/** `packages`, each after those it depends on. */
export function inOrder<T extends Pick<GleamPackage, "name" | "requirements">>(
  packages: readonly T[],
): T[] {
  const ordered = new Set<T>();
  const byName = new Map(packages.map((p) => [p.name, p]));
  const add = (one: T, above: readonly string[]) => {
    if (ordered.has(one)) return;
    if (above.includes(one.name))
      throw new Error(`${one.name}: it needs itself: ${[...above, one.name].join(" needs ")}`);
    for (const name of one.requirements) {
      const needed = byName.get(name);
      if (needed) add(needed, [...above, one.name]);
    }
    ordered.add(one);
  };
  for (const one of packages) add(one, []);
  return [...ordered];
}

/**
 * `project`, the files of a project but its module (./stdlib.ts), with `packages` added as
 * `gleam add` does. The site's own are local ones, for which the editor names no page on HexDocs.
 */
export function withPackages(
  project: Record<string, string>,
  packages: readonly GleamPackage[],
): Record<string, string> {
  const quoted = (names: string[]) => names.map((n) => `"${n}"`).join(", ");
  const place = (name: string) => `build/packages/${name}`;
  const depends = packages
    .map(({ name, checksum }) =>
      checksum === undefined ? `${name} = { path = "${place(name)}" }\n` : `${name} = ">= 0.0.0"\n`,
    )
    .join("");
  const locked = packages.map(({ name, version, requirements, checksum }) => {
    const source =
      checksum === undefined
        ? `source = "local", path = "${place(name)}"`
        : `otp_app = "${name}", source = "hex", outer_checksum = "${checksum}"`;
    return `  { name = "${name}", version = "${version}", build_tools = ["gleam"], requirements = [${quoted(["gleam_stdlib", ...requirements])}], ${source} },\n`;
  });
  return {
    ...project,
    // Each ends with its list of dependencies.
    "gleam.toml": `${project["gleam.toml"]}${depends}`,
    "manifest.toml": `${(project["manifest.toml"] ?? "").replace("\n]\n", () => `\n${locked.join("")}]\n`)}${depends.replace(/"(>= [^"]*)"/g, '{ version = "$1" }')}`,
    ...Object.fromEntries(
      packages.flatMap(({ name, toml, sources }) => [
        [`${place(name)}/gleam.toml`, toml],
        ...Object.entries(sources).map(([path, text]) => [`${place(name)}/src/${path}`, text]),
      ]),
    ),
  };
}

/** What a site added. */
export interface Site {
  /** Each after those it depends on. */
  packages: GleamPackage[];
  /** The JavaScript of the package `name`, if there is one. */
  javascript(name: string): Promise<string> | undefined;
  /** `message`, a compiler's, with what there is where it is about a module that is not. */
  explain(message: string): string;
}

export function siteOf(
  packages: readonly GleamPackage[],
  javascript: Site["javascript"],
  there: string,
): Site {
  return {
    packages: inOrder(packages),
    javascript,
    explain: (message) =>
      there !== "" && /^Unknown module\n/.test(message)
        ? `${message.trimEnd()}\n\nThis playground has ${there}, besides the standard library.`
        : message,
  };
}

/** Reads what the site added. */
export async function loadSite(): Promise<Site> {
  const libraries = await listLibraries();
  const file = (files: readonly string[], end: string) =>
    fetch(files.find((path) => path.endsWith(end)) as string);
  const packages = await Promise.all(
    libraries.map(
      async ({ files }) => (await file(files, ".json")).json() as Promise<GleamPackage>,
    ),
  );
  return siteOf(
    packages,
    (name) => {
      const files = libraries[packages.findIndex((p) => p.name === name)]?.files;
      return files && file(files, ".mjs").then((r) => r.text());
    },
    available(libraries),
  );
}
