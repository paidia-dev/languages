import { applyChanges } from "@paidia/protocol";
import type { Diagnostic, TextDocument } from "@paidia/worker";
import { expect, test } from "vitest";
import type { Config } from "./files.ts";
import { Imports } from "./imports.ts";

const documentation = [
  { "T:System.Text.Rune": "", "T:System.Timers.Timer": "", "T:System.Threading.Timer": "" },
  {
    "T:System.Collections.Generic.Stack`1": "",
    "T:System.Collections.Generic.Stack`1.Enumerator": "",
    "T:System.Environment": "",
    "T:System.Environment.SpecialFolder": "",
    "T:Microsoft.FSharp.Core.Rune": "",
  },
];

/** The fixes for a name in a text whose hidden part ends at `¦`: their titles, or the text after the first. */
function fixes(language: Config["language"], marked: string, name: string) {
  const text = marked.replace("¦", "");
  const codeStart = Math.max(marked.indexOf("¦"), 0);
  const before = text.slice(0, text.indexOf(name)).split("\n");
  const start = { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
  const problem: Diagnostic = {
    range: { start, end: { ...start, character: start.character + name.length } },
    severity: 1,
    code: language === "csharp" ? "CS0246" : "FS0039",
    message: "",
  };
  const document = { uri: "a", text, codeStart } as TextDocument;
  const found = new Imports(language, documentation).fixes(document, [problem]);
  const [edit] = found[0]?.edit.changes["a"] ?? [];
  return {
    titles: found.map(({ title }) => title),
    text: edit ? applyChanges(text, [{ range: edit.range, text: edit.newText }]) : text,
  };
}

test("a type's namespaces, by the ids of the documentation", () => {
  const titles = (name: string) => fixes("csharp", `${name} a;`, name).titles;
  expect(titles("Timer")).toEqual(["using System.Timers;", "using System.Threading;"]);
  expect(titles("Stack")).toEqual(["using System.Collections.Generic;"]);
  // One in another type, and one that F# has open.
  expect([...titles("SpecialFolder"), ...titles("Enumerator")]).toEqual([]);
  expect(titles("Rune")).toEqual(["using System.Text;"]);
});

test("an import goes behind those there are, and never into hidden code", () => {
  const rune = (language: Config["language"], text: string) => fixes(language, text, "Rune").text;
  expect(rune("csharp", "// a\nusing A = B.C; // b\nusing var c = D;\nRune e;")).toBe(
    "// a\nusing A = B.C; // b\nusing System.Text;\nusing var c = D;\nRune e;",
  );
  expect(rune("csharp", "using A;\n¦Rune a;")).toBe("using A;\nusing System.Text;\nRune a;");
  expect(fixes("csharp", "int a;\n¦Rune b;", "Rune").titles).toEqual([]);
  expect(rune("fsharp", "(* a *)\nmodule A\n\nopen B // b\nlet c = Rune 1")).toBe(
    "(* a *)\nmodule A\n\nopen B // b\nopen System.Text\nlet c = Rune 1",
  );
  expect(rune("fsharp", "module A =\n  let b = Rune 1")).toBe(
    "open System.Text\nmodule A =\n  let b = Rune 1",
  );
});
