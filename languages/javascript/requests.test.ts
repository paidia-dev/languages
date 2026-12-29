import type { Requests } from "@paidia/worker";
import ts from "typescript";
import { expect, test } from "vitest";
import { requests } from "./requests.ts";

const URI = "playground:///a/main.js";
const LIBRARY = "/lib/lib.d.ts";
const library =
  "interface Array<T> { /** Its length. */ length: number }\ndeclare function add(first: number, ...more: number[]): number;\n";

/** The answer about `text`, where `|` marks the place. */
function ask<M extends keyof Requests>(
  method: M,
  marked: string,
  more: object = {},
  beside: { name: string; text: string }[] = [],
) {
  const offset = marked.indexOf("|");
  const text = marked.replace("|", "");
  const files = new Map([
    ["/main.js", text],
    [LIBRARY, library],
    ...beside.map(({ name, text }) => [`/${name}`, text] as const),
  ]);
  const host = (checkJs: boolean): ts.LanguageServiceHost => ({
    getCompilationSettings: () => ({ allowJs: true, checkJs, noLib: true, types: [] }),
    getScriptFileNames: () => [...files.keys()],
    getScriptVersion: () => "1",
    getScriptSnapshot: (name) => {
      const found = files.get(name);
      return found === undefined ? undefined : ts.ScriptSnapshot.fromString(found);
    },
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => LIBRARY,
    fileExists: (name) => files.has(name),
    readFile: (name) => files.get(name),
  });
  const all = requests({
    ts,
    service: ts.createLanguageService(host(false)),
    typed: ts.createLanguageService(host(true)),
    sync: () => "/main.js",
    library: (name) => (name === LIBRARY ? library : undefined),
  });
  const before = text.slice(0, offset).split("\n");
  const position = { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
  const document = { uri: URI, text, files: beside };
  const handler = all[method] as (params: object, signal: AbortSignal, about: object) => unknown;
  return handler(
    { textDocument: { uri: URI }, position, ...more },
    new AbortController().signal,
    document,
  );
}

const at = (line: number, start: number, end: number) => ({
  start: { line, character: start },
  end: { line, character: end },
});

test("a name from a file beside the code leads into that file, by the page's address of it", () => {
  const beside = [{ name: "lib/a b.js", text: "\nexport const two = 2;\n" }];
  const code = 'import { two } from "./lib/a b.js";\ntw|o;';
  expect(ask("textDocument/definition", code, {}, beside)).toEqual([
    { uri: "playground:///a/lib/a%20b.js", range: at(1, 13, 16) },
  ]);
});

test("a name leads to its declaration, one of a library to its file, whose text is given", () => {
  expect(ask("textDocument/definition", "const one = 1;\no|ne;")).toEqual([
    { uri: URI, range: at(0, 6, 9) },
  ]);
  const uri = "playground://outside/lib/lib.d.ts";
  expect(ask("textDocument/definition", "a|dd(1);")).toEqual([{ uri, range: at(1, 17, 20) }]);
  expect(ask("workspace/textDocumentContent", "|", { uri })).toEqual({ text: library });
  expect(ask("workspace/textDocumentContent", "|", { uri: URI })).toBeNull();
});

test("references are the document's, with the declaration if it is asked for", () => {
  const text = "const one = 1;\no|ne + one;";
  const uses = [at(1, 0, 3), at(1, 6, 9)].map((range) => ({ uri: URI, range }));
  expect(ask("textDocument/references", text, { context: { includeDeclaration: false } })).toEqual(
    uses,
  );
  expect(ask("textDocument/references", text, { context: { includeDeclaration: true } })).toEqual([
    { uri: URI, range: at(0, 6, 9) },
    ...uses,
  ]);
});

test("a new name changes what the document declares, and keeps the name of a property", () => {
  const text = "const o|ne = 1;\nconst all = { one };";
  expect(ask("textDocument/prepareRename", text)).toEqual(at(0, 6, 9));
  expect(ask("textDocument/rename", text, { newName: "two" })).toEqual({
    changes: {
      [URI]: [
        { range: at(0, 6, 9), newText: "two" },
        { range: at(1, 14, 17), newText: "one: two" },
      ],
    },
  });
  expect(ask("textDocument/prepareRename", "a|dd(1);")).toBeNull();
  expect(ask("textDocument/rename", "a|dd(1);", { newName: "plus" })).toBeNull();
  for (const newName of ["class", "let", "a b", "1x", "", "#a", "a-b"])
    expect(ask("textDocument/rename", text, { newName }), newName).toBeNull();
  for (const newName of ["of", "é$1"])
    expect(ask("textDocument/rename", text, { newName }), newName).not.toBeNull();
  const own = "class A { #|n = 1; m() { return this.#n; } }";
  expect(ask("textDocument/rename", own, { newName: "m" })).toBeNull();
  expect(ask("textDocument/rename", own, { newName: "#m" })).not.toBeNull();
});

test("a call shows its signature, and the parameter that the cursor is at", () => {
  const label = "add(first: number, ...more: number[]): number";
  expect(ask("textDocument/signatureHelp", "add(1, 2, 3|);")).toMatchObject({
    activeSignature: 0,
    activeParameter: 1,
    signatures: [{ label, parameters: [{ label: [4, 17] }, { label: [19, 36] }] }],
  });
  expect(ask("textDocument/signatureHelp", "1|;")).toBeNull();
});

test("a diagnostic's quick fix is an edit of the document", () => {
  const fixes = (code: number, range: object, text: string) => {
    const context = { diagnostics: [{ code, range }] };
    const found = ask("textDocument/codeAction", text, { range, context }) as {
      title: string;
      edit: { changes: Record<string, object[]> };
    }[];
    return found.map(({ title, edit }) => [title, edit.changes[URI]]);
  };
  const name = at(1, 0, 5);
  expect(fixes(2552, name, "const count = 1;\ncuont|;")).toEqual([
    ["Change spelling to 'count'", [{ range: name, newText: "count" }]],
  ]);
  expect(fixes(1308, at(0, 18, 25), "const f = () => { await 1|; }")).toEqual([
    ["Add async modifier to containing function", [{ range: at(0, 10, 10), newText: "async " }]],
  ]);
  expect(fixes(2451, name, "let a = 1;\nlet a = 2|;")).toEqual([]);
});

test("formatting indents as the page asks", () => {
  const options = { tabSize: 4, insertSpaces: true };
  expect(ask("textDocument/formatting", "if (true) {\n1;\n}|", { options })).toEqual([
    {
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 0 } },
      newText: "    ",
    },
  ]);
});
