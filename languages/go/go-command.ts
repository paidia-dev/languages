/**
 * What the language server asks the `go` command, answered without one: gopls learns the packages
 * from `go list` and the environment from `go env`, and a worker starts no process. The library's
 * packages are listed when the package is built (./pack.ts), as are those of the modules a site
 * adds (./libraries.ts); the documents' are read here from
 * their text, which gopls writes beside the question (`-overlay`).
 */
import type { Files } from "./files.ts";
import { fileHead, isInternal, lineOf } from "./imports.ts";
import { notThere } from "./library.ts";

/** What `go list -json` says of a package, as much as gopls reads. */
export interface ListedPackage {
  ImportPath: string;
  Name: string;
  GoFiles?: string[];
  /** Vendored ones by their full path, `vendor/…`. */
  Imports?: string[];
  /** Of a package of a site's module: where its files are, and the module. */
  Dir?: string;
  Module?: { Path: string; Version?: string; Dir: string; GoMod: string; GoVersion?: string };
}

export interface Answer {
  stdout: string;
  stderr: string;
  code: number;
}

export const GOROOT = "/usr/local/go";
/** Where the library's packages are, each in the directory of its path. */
export const LIBRARY = `${GOROOT}/src/`;
/** The module every document is a package of, each in a directory of its own. */
export const WORKSPACE = "/play";
const MODULE = "play";

/** The build tag of a file that is a program of its own, which `go build` leaves out. */
const IGNORED = /^\/\/go:build ignore\s*$/m;

const answered = (stdout: string): Answer => ({ stdout, stderr: "", code: 0 });

/** The packages imported by the paths a source names, where the two differ. */
function importMap(imports: readonly string[]): Record<string, string> | undefined {
  const vendored = imports.filter((path) => path.startsWith("vendor/"));
  return vendored.length > 0
    ? Object.fromEntries(vendored.map((path) => [path.slice("vendor/".length), path]))
    : undefined;
}

/**
 * Answers the `go` command for the library `packages` of release `version`, and those of the
 * site's own modules, which `there` lists for the reader.
 */
export function goCommand(
  files: Files,
  packages: readonly ListedPackage[],
  version: string,
  there = "",
) {
  const library = new Map(packages.map((p) => [p.ImportPath, p]));
  const directories = new Map(packages.map((p) => [p.Dir ?? LIBRARY + p.ImportPath, p.ImportPath]));
  // The site's own code, unlike a published module, has no version.
  const unpublished = packages.flatMap(({ Module: m }) => (m && !m.Version ? [m.Path] : []));
  const language = version.split(".").slice(0, 2).join(".");
  const minor = Number(language.split(".")[1]);

  const environment: Record<string, string> = {
    GO111MODULE: "",
    GOARCH: "wasm",
    GOCACHE: "/cache/go-build",
    GOENV: "off",
    GOFLAGS: "",
    GOMODCACHE: "/go/pkg/mod",
    GOOS: "js",
    GOPATH: "/go",
    // These are not on pkg.go.dev, where a hover would link to their functions.
    GOPRIVATE: [...new Set([MODULE, ...unpublished])].join(","),
    GOPROXY: "off",
    GOROOT,
    GOTOOLCHAIN: "local",
    GOVERSION: `go${version}`,
    GOWORK: "",
  };

  /** The documents by path: gopls holds them, and says here what they are. */
  const documents = (overlay: string | undefined): Map<string, string> => {
    const text = overlay && files.readText(overlay);
    if (!text) return new Map();
    const { replace } = JSON.parse(text) as { replace: Record<string, string> };
    return new Map(
      Object.entries(replace)
        .filter(([path]) => path.startsWith(`${WORKSPACE}/`) && path.endsWith(".go"))
        .map(([path, copy]) => [path, files.readText(copy) ?? ""]),
    );
  };

  /** `go list -json` of the packages that match, and of all they import before them. */
  const list = (patterns: string[], overlay: string | undefined): string => {
    const found = new Map<string, object>();
    const add = (path: string, depOnly: boolean) => {
      if (found.has(path)) return;
      const p = library.get(path);
      const kept = depOnly ? { DepOnly: true } : {};
      if (p === undefined) {
        found.set(path, {
          ImportPath: path,
          ...kept,
          Error: { Err: notThere(path, there) },
        });
        return;
      }
      const imports = p.Imports ?? [];
      for (const needed of imports) add(needed, true);
      const map = importMap(imports);
      found.set(path, {
        Dir: LIBRARY + path,
        ...p,
        ...kept,
        ...(path === "unsafe" ? {} : { CompiledGoFiles: p.GoFiles }),
        ...(map ? { ImportMap: map } : {}),
      });
    };
    for (const pattern of patterns) {
      // By its path, or by its directory.
      const path = directories.get(pattern) ?? pattern;
      if (library.has(path)) add(path, false);
    }
    for (const [path, text] of documents(overlay)) {
      const slash = path.lastIndexOf("/");
      const directory = path.slice(0, slash);
      const { name, at, imports } = fileHead(text);
      // A file that is in no package by its build tag is one of its own, by its path.
      const alone = IGNORED.test(text.slice(0, at));
      if (!patterns.some((pattern) => (alone ? pattern === path : matches(pattern, directory))))
        continue;
      for (const needed of imports.keys()) add(needed, true);
      const file = path.slice(slash + 1);
      const importPath = alone
        ? "command-line-arguments"
        : MODULE + directory.slice(WORKSPACE.length);
      const [internal, place = 0] = [...imports].find(([needed]) => isInternal(needed)) ?? [];
      const { line, character } = lineOf(text, place);
      found.set(importPath, {
        ImportPath: importPath,
        Name: name || "main",
        Dir: directory,
        GoFiles: [file],
        CompiledGoFiles: [file],
        Imports: [...imports.keys()],
        ...(internal === undefined
          ? {}
          : {
              Error: {
                ImportStack: [importPath],
                Pos: `${path}:${line + 1}:${character + 1}`,
                Err: `use of internal package ${internal} not allowed`,
              },
            }),
        Module: {
          Path: MODULE,
          Main: true,
          Dir: WORKSPACE,
          GoMod: `${WORKSPACE}/go.mod`,
          GoVersion: language,
        },
      });
    }
    return [...found.values()].map((p) => JSON.stringify(p)).join("\n");
  };

  return (argv: readonly string[]): Answer => {
    const [, verb, ...args] = argv;
    const flags = args.filter((arg) => arg.startsWith("-"));
    const names = args.filter((arg) => !arg.startsWith("-"));
    const flag = (name: string) =>
      flags.find((f) => f.startsWith(`-${name}=`))?.slice(name.length + 2);
    switch (verb) {
      case "version":
        return answered(`go version go${version} js/wasm\n`);
      case "env":
        return answered(
          JSON.stringify(Object.fromEntries(names.map((name) => [name, environment[name] ?? ""]))),
        );
      case "list": {
        // `-f <template>` asks one thing of the environment.
        const template = flags.includes("-f") ? names[0] : undefined;
        if (template === "{{context.ReleaseTags}}")
          return answered(
            `[${Array.from({ length: minor }, (_, i) => `go1.${i + 1}`).join(" ")}]\n`,
          );
        if (template === "{{context.GOARCH}} {{context.Compiler}}") return answered("wasm gc\n");
        if (template !== undefined) break;
        return answered(list(names, flag("overlay")));
      }
      case "mod":
        // Nothing to tidy: there are no modules but the documents' own.
        return answered("");
    }
    return { stdout: "", stderr: `go ${verb}: not available here\n`, code: 1 };
  };
}

/** Whether a pattern of `go list` names a directory: its path, its package's, or `…/...`. */
function matches(pattern: string, directory: string): boolean {
  if (pattern.endsWith("/...")) {
    const root = pattern.slice(0, -"/...".length);
    return directory === root || directory.startsWith(`${root}/`);
  }
  const path = pattern.replace(/\/$/, "");
  return path === directory || path === MODULE + directory.slice(WORKSPACE.length);
}
