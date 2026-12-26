import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { inlayHints } from "./inlay.ts";
import { quickInfo } from "./quickinfo.ts";
import { type Compiler, startCompiler } from "./tsc.ts";
import { Workspace } from "./workspace.ts";

const WASM = join(
  import.meta.dirname,
  "../../node_modules/@typescript/typescript-wasip1-wasm/lib/tsc.wasm",
);

let compiler: Compiler;
beforeAll(async () => {
  compiler = await startCompiler({ module: await WebAssembly.compile(readFileSync(WASM)) });
}, 60_000);

/** A workspace holding `text` as one document; its file name. */
function open(text: string) {
  const workspace = new Workspace(compiler);
  const name = workspace.open({ uri: "playground:///typescript/main.ts", text, files: [] });
  return { workspace, name };
}

describe("diagnostics", () => {
  test("a change is checked again, a new document joins the program", () => {
    const { workspace, name } = open('const n: number = "one";\n');
    const texts = () =>
      workspace
        .project()
        .program.getSemanticDiagnostics(name)
        .map((d) => d.text);
    expect(texts()).toEqual(["Type 'string' is not assignable to type 'number'."]);
    workspace.open({
      uri: "playground:///typescript/main.ts",
      text: "const n: number = 1;\n",
      files: [],
    });
    expect(texts()).toEqual([]);
    const other = workspace.open({
      uri: "playground:///typescript/other",
      text: "let s: string = 2;\n",
      files: [],
    });
    expect(other).toBe("/typescript/other.ts");
    expect(workspace.project().program.getSemanticDiagnostics(other)).toHaveLength(1);
  });

  test("the files beside a document come, change and go", () => {
    const uri = "playground:///typescript/main.ts";
    const text = 'import { a } from "./dir/a.js";\nconst n: number = a;\n';
    const { workspace, name } = open(text);
    const texts = (value?: string) => {
      const files =
        value === undefined ? [] : [{ name: "dir/a.ts", text: `export const a = ${value};\n` }];
      workspace.open({ uri, text, files });
      return workspace
        .project()
        .program.getSemanticDiagnostics(name)
        .map((d) => d.code);
    };
    const [NO_MODULE, WRONG_TYPE] = [2307, 2322];
    expect(texts()).toEqual([NO_MODULE]);
    expect(texts("1")).toEqual([]);
    expect(texts('"one"')).toEqual([WRONG_TYPE]);
    expect(texts()).toEqual([NO_MODULE]);
    expect(texts("2")).toEqual([]);
  });

  test("the environment is known, the DOM is not", () => {
    const { workspace, name } = open("console.log(1);\nnew Worker('');\ndocument.title;\n");
    const texts = workspace
      .project()
      .program.getSemanticDiagnostics(name)
      .map((d) => d.text);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/^Cannot find name 'document'\./);
  });
});

describe("hover", () => {
  const text = [
    "/** Adds two numbers. */",
    "function add(a: number, b: number) { return a + b; }",
    'const greeting = "hi";',
    "let total = add(1, 2);",
    "interface Point { x: number }",
    "const p: Point = { x: 1 };",
    "console.log(greeting, p.x, total);",
    "",
  ].join("\n");
  const hover = (word: string, nth = 0) => {
    const { workspace, name } = open(text);
    let offset = -1;
    for (let i = 0; i <= nth; i++) offset = text.indexOf(word, offset + 1);
    return quickInfo(workspace.project().checker, workspace.sourceFile(name), offset + 1);
  };

  test("a declaration as TypeScript shows it, then its documentation", () => {
    expect(hover("add", 1)).toBe(
      "```typescript\nfunction add(a: number, b: number): number\n```\n\nAdds two numbers.",
    );
    expect(hover("greeting")).toBe('```typescript\nconst greeting: "hi"\n```');
    expect(hover("total")).toBe("```typescript\nlet total: number\n```");
    expect(hover("a:")).toBe("```typescript\n(parameter) a: number\n```");
    expect(hover("Point")).toBe("```typescript\ninterface Point\n```");
    expect(hover("x", 2)).toBe("```typescript\n(property) Point.x: number\n```");
    expect(hover("log")).toContain("(method) Console.log(...data: any[]): void");
    expect(hover("console")).toContain("var console: Console");
  });

  test("no hover off a name", () => {
    const { workspace, name } = open(text);
    expect(quickInfo(workspace.project().checker, workspace.sourceFile(name), 0)).toBeNull();
  });
});

describe("inlay hints", () => {
  const hints = (text: string) => {
    const { workspace, name } = open(text);
    return inlayHints(workspace.project().checker, workspace.sourceFile(name), 0, text.length).map(
      (h) => `${text.slice(0, h.offset).split("\n").length}:${h.label}`,
    );
  };

  test("inferred types, return types and parameter names at literals", () => {
    expect(
      hints(
        [
          "const xs = [1, 2];",
          "function add(a: number, b: number) { return a + b; }",
          "add(1, 2);",
          "",
        ].join("\n"),
      ),
    ).toEqual(["1:: number[]", "2:: number", "3:a:", "3:b:"]);
  });

  test("a callback's parameters, an enum's values, a property", () => {
    expect(
      hints(
        [
          "[1, 2].map((x) => x * 2);",
          "enum Color { Red, Green }",
          "class C { count = 0; }",
          "",
        ].join("\n"),
      ),
    ).toEqual(["1:: number", "1:: number", "2:= 0", "2:= 1", "3:: number"]);
  });

  test("none that repeat what the text says", () => {
    expect(
      hints(
        [
          'const greeting = "hi";',
          "const point = { x: 1 };",
          "const date = new Date();",
          "let x = 1;",
          "function f(x: number) {}",
          "f(x);",
          "f(",
          "  // x",
          "  1,",
          ");",
          "",
        ].join("\n"),
      ),
    ).toEqual(["4:: number", "5:: void"]);
  });
});

describe("completion", () => {
  test("a member after a dot", () => {
    const text = "console.l";
    const { workspace, name } = open(text);
    const entries =
      workspace.project().languageService.getCompletionsAtPosition(name, text.length)?.entries ??
      [];
    expect(entries.map((e) => e.name)).toContain("log");
  });
});
