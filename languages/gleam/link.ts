/**
 * Links a compiled Gleam program to the packages it imports. A blob: URL has no neighbours, so
 * each package is one ES module, bundled at build time (`stdlib.mjs`, ./stdlib.ts; a site's own,
 * ./libraries.ts), which exports a namespace for each of its files under `exportName`; and each
 * import the compiler wrote (`../gleam_stdlib/gleam/io.mjs`, `./gleam.mjs`) is pointed at a small
 * module that re-exports the names of one of them. A bundle's imports of other packages are
 * `gleam:<package>/<file>`.
 *
 * The standard library is loaded once: it keeps nothing. A site's libraries may, in their
 * JavaScript, so each program gets its own, and only those it imports.
 */

/** A module made of a text: its URL, and what removes it. */
export interface Made {
  url: string;
  dispose(): void;
}

export type Namespace = Record<string, unknown>;

/** Where the modules are made and loaded. */
export interface Loader {
  make(text: string): Made;
  load(url: string): Promise<Namespace>;
  /** The standard library's URL. */
  standard: string;
  /** The bundle of another package, if there is one of the name. */
  bundle(name: string): Promise<string> | undefined;
}

/** The scheme of a bundle's import from another package. */
export const SCHEME = "gleam:";
/** The prelude, which each package has as its `gleam.mjs`. */
export const PRELUDE = "prelude.mjs";
const STDLIB = "gleam_stdlib";

/** The name under which a bundle exports its file `path` (`gleam/list.mjs`). */
export const exportName = (path: string): string =>
  `m_${path
    .replace(/\.mjs$/, "")
    .replace(/\W/g, (c) => (c === "/" ? "$" : `$${c.charCodeAt(0).toString(16)}$`))}`;

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** An import of the compiler's, or of a bundle's from another package. */
const IMPORT = /^(import\b[^;"]*?)"((?:\.\.?\/|gleam:)[^"]+)"/gm;

interface Package {
  url: string;
  namespaces: Record<string, Namespace>;
  /** The modules that re-export its files. */
  files: Map<string, Made>;
}

const missing = (specifier: string) =>
  new Error(`The program imports ${specifier}, which does not exist.`);

export function createLinker({ make, load, standard, bundle }: Loader) {
  const open = async (url: string): Promise<Package> => ({
    url,
    namespaces: (await load(url)) as Record<string, Namespace>,
    files: new Map(),
  });
  let library: Promise<Package> | undefined;

  /** The URL of the module that re-exports one file. */
  function file({ url, namespaces, files }: Package, path: string, specifier: string): string {
    const known = files.get(path);
    if (known) return known.url;
    const name = exportName(path);
    const namespace = namespaces[name];
    if (namespace === undefined) throw missing(specifier);
    const names = Object.keys(namespace).filter((n) => IDENTIFIER.test(n));
    const made = make(
      [
        `import { ${name} as namespace } from ${JSON.stringify(url)};`,
        `const { ${names.map((n, i) => `${n}: _${i}`).join(", ")} } = namespace;`,
        `export { ${names.map((n, i) => `_${i} as ${n}`).join(", ")} };`,
        "",
      ].join("\n"),
    );
    files.set(path, made);
    return made.url;
  }

  /**
   * Links and loads the module `js`, the program, or `tests` with it, which import it. `dispose`
   * removes them with their libraries.
   */
  return async function link(
    js: string,
    tests?: string,
  ): Promise<{ module: Promise<Namespace>; dispose(): void }> {
    const made: Made[] = [];
    const own = new Map<string, Promise<Package>>();
    const dispose = () => {
      for (const one of made.splice(0)) one.dispose();
    };

    const packageOf = (name: string, specifier: string): Promise<Package> => {
      if (name === STDLIB) {
        library ??= open(standard);
        return library;
      }
      let one = own.get(name);
      if (one === undefined) {
        const source = bundle(name);
        if (source === undefined) throw missing(specifier);
        one = (async () => {
          const text = make(await linked(await source));
          made.push(text);
          return open(text.url);
        })();
        own.set(name, one);
      }
      return one;
    };

    /** `text` with each import pointed at the package that has it, or at one of `beside`. */
    async function linked(text: string, beside: Record<string, string> = {}): Promise<string> {
      const urls = new Map(Object.entries(beside));
      for (const [, , specifier = ""] of text.matchAll(IMPORT)) {
        if (urls.has(specifier)) continue;
        const [, name = "", path = ""] = /^(?:\.\.\/|gleam:)(\w+)\/(.+)$/.exec(specifier) ?? [];
        // The program's own `./gleam.mjs`, and a package's.
        const prelude = path === "gleam.mjs" || specifier === "./gleam.mjs";
        const from = await packageOf(prelude ? STDLIB : name, specifier);
        urls.set(specifier, file(from, prelude ? PRELUDE : path, specifier));
      }
      return text.replace(
        IMPORT,
        (_, head: string, specifier: string) => `${head}${JSON.stringify(urls.get(specifier))}`,
      );
    }

    try {
      let program = make(await linked(js));
      made.push(program);
      if (tests !== undefined) {
        program = make(await linked(tests, { "./main.mjs": program.url }));
        made.push(program);
      }
      return {
        module: load(program.url),
        dispose: () => {
          dispose();
          for (const one of own.values())
            void one.then(({ files }) => {
              for (const f of files.values()) f.dispose();
            });
        },
      };
    } catch (error) {
      dispose();
      throw error;
    }
  };
}
