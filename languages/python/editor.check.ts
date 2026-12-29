/**
 * What the Python editor's language server answers beside diagnostics, hover and completion
 * (./requests.ts), from ty as it is built. Run by the `python-editor` check, under Node.js in the
 * world the sandbox frame gives a worker:
 *
 *   node languages/python/editor.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: editor.check.ts <package-dir>");
const pkg = await startPackage(dir, { roles: ["lsp"] });

const TEXT = `import math

def greet(name, times=1):
    """Greets."""
    return name*times

greet("a", 2)
print(math.sqrt(2))
`;
const uri = pkg.open(TEXT);
const ask = (method: string, more: object = {}) =>
  pkg.request(method, { textDocument: { uri }, ...more });
const place = (line: number, character: number) => ({ position: { line, character } });
const at = (line: number, start: number, end: number) => ({
  start: { line, character: start },
  end: { line, character: end },
});

const [library] = (await ask("textDocument/definition", place(7, 13))) as { uri: string }[];
assert.equal(library?.uri, "playground://outside/stdlib/math/__init__.pyi");
const { text } = (await pkg.request("workspace/textDocumentContent", library)) as { text: string };
assert.match(text, /def sqrt\(/);

const uses = { context: { includeDeclaration: false } };
assert.deepEqual(await ask("textDocument/references", { ...place(6, 2), ...uses }), [
  { uri, range: at(6, 0, 5) },
]);

assert.deepEqual(await ask("textDocument/prepareRename", place(6, 2)), at(6, 0, 5));
assert.deepEqual(await ask("textDocument/rename", { ...place(6, 2), newName: "hail" }), {
  changes: {
    [uri]: [
      { range: at(2, 4, 9), newText: "hail" },
      { range: at(6, 0, 5), newText: "hail" },
    ],
  },
});
assert.equal(await ask("textDocument/prepareRename", place(7, 2)), null, "a name of the library");
for (const newName of ["class", "a b", "1x"])
  assert.equal(await ask("textDocument/rename", { ...place(6, 2), newName }), null, newName);

const help = (await ask("textDocument/signatureHelp", place(6, 7))) as {
  signatures: { label: string }[];
};
assert.equal(help.signatures[0]?.label.includes("times"), true);
assert.equal(help.signatures[0]?.label.includes("->"), false, "a type that ty does not know");

const options = { options: { tabSize: 4, insertSpaces: true } };
const [edit] = (await ask("textDocument/formatting", options)) as { newText: string }[];
assert.match(edit?.newText ?? "", /return name \* times\n\n\ngreet/);

// A name that a module of the library has: the fix is its import. That the error can be hidden is no fix.
const unknown = pkg.open("é = 1\nprint(math.sqrt(é), nowhere)\n");
const context = { diagnostics: await pkg.diagnostics(unknown) };
assert.equal(context.diagnostics.length, 2);
const asked = { textDocument: { uri: unknown }, range: at(1, 0, 29), context };
const fixes = (await pkg.request("textDocument/codeAction", asked)) as object[];
assert.deepEqual(fixes, [
  {
    title: "import math",
    kind: "quickfix",
    diagnostics: context.diagnostics.slice(0, 1),
    edit: { changes: { [unknown]: [{ range: at(0, 0, 0), newText: "import math\n" }] } },
  },
]);

await pkg.close();
console.log("ok   definition, references, rename, signatures, formatting and quick fixes");
