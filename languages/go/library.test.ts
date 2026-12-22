import { describe, expect, it } from "vitest";
import { Files } from "./files.ts";
import { goCommand, WORKSPACE } from "./go-command.ts";
import { fileHead } from "./imports.ts";
import { pack, unpack } from "../pack.ts";
import { closure, importsOf } from "./library.ts";

describe("fileHead", () => {
  it("reads the package and its imports, in every form", () => {
    const text = [
      "// Package p",
      "/* a\n comment */ package p; import `a/b`",
      'import ( "fmt"; . "math" // here',
      '\t_ "embed"',
      '\tm "math/rand/v2")',
      'import "fmt"',
      'var s = "import \\"os\\""',
    ].join("\n");
    expect(fileHead(text)).toEqual({
      name: "p",
      at: 38,
      imports: new Map([
        ["a/b", 48],
        ["fmt", 63],
        ["math", 72],
        ["embed", 90],
        ["math/rand/v2", 101],
      ]),
    });
  });

  it("stops where the reader is still typing", () => {
    expect(fileHead('package main\nimport (\n\t"fmt"\n\t"os\n)\n')).toEqual({
      name: "main",
      at: 8,
      imports: new Map([["fmt", 23]]),
    });
    expect(fileHead("func main() {}")).toMatchObject({ name: "", imports: new Map() });
  });
});

it("finds what a program needs of the library", () => {
  const index = {
    version: "1.27.5",
    packages: {
      a: { pack: "x", imports: ["internal/b"] },
      "internal/b": { pack: "x", imports: ["c"] },
      c: { pack: "x", imports: [] },
      d: { pack: "x", imports: [] },
    },
  };
  const imports = importsOf(index, ['package main\nimport ("a"; "internal/b"; "none")\n']);
  expect([...imports]).toEqual(["a"]);
  expect([...closure(index, imports)].sort()).toEqual(["a", "c", "internal/b"]);
});

it("unpacks what it packed", () => {
  const files = [
    ["a", new Uint8Array([1, 2])],
    ["ü/b", new Uint8Array(0)],
    ["c", new Uint8Array([3])],
  ] as const;
  expect([...unpack(pack(files))].map(([path, data]) => [path, [...data]])).toEqual([
    ["a", [1, 2]],
    ["ü/b", []],
    ["c", [3]],
  ]);
});

describe("goCommand", () => {
  const files = new Files();
  files.write("/tmp/copy.go", 'package main\nimport ("net"; "nope")\n');
  files.write("/tmp/alone.go", '//go:build ignore\n\npackage main\n\nimport "vendor/x/dns"\n');
  files.write(
    "/tmp/overlay.json",
    JSON.stringify({
      replace: {
        [`${WORKSPACE}/p1/main.go`]: "/tmp/copy.go",
        [`${WORKSPACE}/p2/main.go`]: "/tmp/alone.go",
      },
    }),
  );
  const go = goCommand(
    files,
    [
      { ImportPath: "net", Name: "net", GoFiles: ["n.go"], Imports: ["vendor/x/dns"] },
      { ImportPath: "vendor/x/dns", Name: "dns", GoFiles: ["d.go"] },
    ],
    "1.27.5",
  );
  const list = (...patterns: string[]) =>
    go(["go", "list", "-e", "-json=Name", "-overlay=/tmp/overlay.json", "--", ...patterns])
      .stdout.split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  it("lists a document's package, and what it needs before it", () => {
    const found = list(`${WORKSPACE}/...`);
    expect(found.map((p) => [p["ImportPath"], p["DepOnly"] ?? false])).toEqual([
      ["vendor/x/dns", true],
      ["net", true],
      ["nope", true],
      ["play/p1", false],
    ]);
    expect(found[1]?.["ImportMap"]).toEqual({ "x/dns": "vendor/x/dns" });
    expect(found[2]?.["Error"]).toEqual({
      Err: "package nope is not in std, and this playground has the standard library only",
    });
    expect(found[3]).toMatchObject({
      Name: "main",
      GoFiles: ["main.go"],
      Imports: ["net", "nope"],
    });
  });

  it("lists a file that a build tag leaves out by its path, and names an internal import", () => {
    const found = list(`${WORKSPACE}/p2/main.go`);
    expect(found.map((p) => p["ImportPath"])).toEqual(["vendor/x/dns", "command-line-arguments"]);
    expect(found[1]?.["Error"]).toEqual({
      ImportStack: ["command-line-arguments"],
      Pos: `${WORKSPACE}/p2/main.go:5:8`,
      Err: "use of internal package vendor/x/dns not allowed",
    });
  });

  it("finds a package of the library by its path or directory, with no document open", () => {
    const none = (pattern: string) => go(["go", "list", "-e", "-json=Name", "--", pattern]).stdout;
    expect(none("vendor/x/dns")).toBe(none("/usr/local/go/src/vendor/x/dns"));
    expect(JSON.parse(none("vendor/x/dns"))).toMatchObject({
      Dir: "/usr/local/go/src/vendor/x/dns",
    });
    expect(none(`${WORKSPACE}/...`)).toBe("");
  });

  it("finds a package of a site's module where its files are, and says which there are", () => {
    const Module = { Path: "x.org/m", Dir: "/site/x.org/m", GoMod: "/site/x.org/m/go.mod" };
    const added = { ImportPath: "x.org/m/a", Name: "a", Dir: "/site/x.org/m/a", Module };
    const answer = goCommand(files, [added], "1.27.5", "x.org/m/a");
    const [byPath, byDirectory] = ["x.org/m/a", "/site/x.org/m/a"].map(
      (pattern) => answer(["go", "list", "-e", "-json=Name", "--", pattern]).stdout,
    );
    expect(byPath).toBe(byDirectory);
    expect(JSON.parse(byPath ?? "")).toMatchObject({ Dir: "/site/x.org/m/a", Module });
    expect(answer(["go", "env", "-json", "GOPRIVATE"]).stdout).toBe('{"GOPRIVATE":"play,x.org/m"}');
    const missing = answer(["go", "list", "-e", "-overlay=/tmp/overlay.json", "--", "play/p1"]);
    expect(missing.stdout).toContain("this playground has beside it only x.org/m/a");
  });

  it("answers what gopls asks of the environment, and refuses the rest", () => {
    expect(go(["go", "env", "-json", "GOOS", "GOROOT"]).stdout).toBe(
      '{"GOOS":"js","GOROOT":"/usr/local/go"}',
    );
    expect(
      go(["go", "list", "-f", "{{context.GOARCH}} {{context.Compiler}}", "--", "unsafe"]),
    ).toEqual({
      stdout: "wasm gc\n",
      stderr: "",
      code: 0,
    });
    expect(go(["go", "build"]).code).toBe(1);
  });
});
