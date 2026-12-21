/**
 * What the language server asks the `go` command, answered without one: gopls learns the packages
 * from `go list` and the environment from `go env`, and a worker starts no process. The library's
 * packages are listed when the package is built (./pack.ts); the documents' are read here from
 * their text, which gopls writes beside the question (`-overlay`).
 */
import type { Files } from "./files.ts";
import { fileHead } from "./imports.ts";

/** What `go list -json` says of a package, as much as gopls reads. */
export interface ListedPackage {
  ImportPath: string;
  Name: string;
  GoFiles?: string[];
  /** Vendored ones by their full path, `vendor/…`. */
  Imports?: string[];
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

const answered = (stdout: string): Answer => ({ stdout, stderr: "", code: 0 });

/** The packages imported by the paths a source names, where the two differ. */
function importMap(imports: readonly string[]): Record<string, string> | undefined {
  const vendored = imports.filter((path) => path.startsWith("vendor/"));
  return vendored.length > 0
    ? Object.fromEntries(vendored.map((path) => [path.slice("vendor/".length), path]))
    : undefined;
}

/** Answers the `go` command for the library `packages` of release `version`. */
export function goCommand(files: Files, packages: readonly ListedPackage[], version: string) {
  const library = new Map(packages.map((p) => [p.ImportPath, p]));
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
    // The documents are not on pkg.go.dev, where a hover would link to their functions.
    GOPRIVATE: MODULE,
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
          Error: { Err: `package ${path} is not in std` },
        });
        return;
      }
      const imports = p.Imports ?? [];
      for (const needed of imports) add(needed, true);
      const map = importMap(imports);
      found.set(path, {
        ...p,
        ...kept,
        Dir: LIBRARY + path,
        ...(path === "unsafe" ? {} : { CompiledGoFiles: p.GoFiles }),
        ...(map ? { ImportMap: map } : {}),
      });
    };
    for (const pattern of patterns) {
      // By its path, or by its directory.
      const path = pattern.startsWith(LIBRARY) ? pattern.slice(LIBRARY.length) : pattern;
      if (library.has(path)) add(path, false);
    }
    for (const [path, text] of documents(overlay)) {
      const at = path.lastIndexOf("/");
      const directory = path.slice(0, at);
      if (!patterns.some((pattern) => matches(pattern, directory))) continue;
      const { name, imports } = fileHead(text);
      for (const needed of imports) add(needed, true);
      const file = path.slice(at + 1);
      const importPath = MODULE + directory.slice(WORKSPACE.length);
      found.set(importPath, {
        ImportPath: importPath,
        Name: name || "main",
        Dir: directory,
        GoFiles: [file],
        CompiledGoFiles: [file],
        Imports: imports,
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

/** Whether a pattern of `go list` names a directory: its path, `…/...`, or a file in it. */
function matches(pattern: string, directory: string): boolean {
  if (pattern.endsWith("/...")) {
    const root = pattern.slice(0, -"/...".length);
    return directory === root || directory.startsWith(`${root}/`);
  }
  const path = pattern.replace(/\/$/, "");
  return path === directory || path === MODULE + directory.slice(WORKSPACE.length);
}
