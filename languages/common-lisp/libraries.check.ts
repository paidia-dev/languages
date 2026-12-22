/**
 * Checks a package with libraries of the site's own (`sources` of the engine; those of the folder
 * libraries): a program and the editor find them, and a library that is not there is named. Run by
 * the `common-lisp-libraries` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/common-lisp/libraries.check.ts <package-dir>
 */
import { deepStrictEqual } from "node:assert";
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: libraries.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["lsp", "outputs"], variant: 0 });

async function run(name: string, text: string) {
  const uri = pkg.open(text, { uri: `playground:///run/${name}.lisp` });
  const { items, status } = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 60_000 },
  );
  const texts = items
    .filter(({ kind }) => kind.startsWith("text/"))
    .map(({ data }) => (typeof data === "string" ? data : (data as { text: string }).text));
  return [status, ...texts].join("\n").trimEnd();
}

async function marks(name: string, text: string) {
  const uri = pkg.open(text, { uri: `playground:///edit/${name}.lisp` });
  return (await pkg.diagnostics(uri)).map((d) => `${d.range.start.line + 1}: ${d.message}`);
}

const PROGRAM = `(require "greetings")
(greetings:greet "Ada")
(greetings:with-greeting ("Good evening") (greetings:greet "Grace"))
`;
deepStrictEqual(await run("greets", PROGRAM), 'ok\n=> "Hello, Ada!"\n\n=> "Good evening, Grace!"');
deepStrictEqual(await marks("greets", PROGRAM), []);
// Asked again, after a text with a package of its own.
deepStrictEqual(await marks("own", "(defpackage mine (:use cl))\n(in-package mine)\n1\n"), []);
deepStrictEqual(await marks("again", `${PROGRAM}(greetings:greet)\n(greetings:missing 1)\n`), [
  "4: greet takes (name), and is given 0 arguments",
  '5: Cannot find the external symbol MISSING in #<"GREETINGS" package>.',
]);
const NONE = '(require "asdf")\n';
deepStrictEqual(await marks("none", NONE), [
  "1: There is no library asdf here. There is endings, greetings",
]);
deepStrictEqual(
  await run("none", NONE),
  "error\nmain.lisp:1: There is no library asdf here. There is endings, greetings",
);

const uri = pkg.open(PROGRAM, { uri: "playground:///edit/hover.lisp" });
const at = { textDocument: { uri }, position: { line: 1, character: 15 } };
const hover = JSON.stringify(await pkg.request("textDocument/hover", at));
if (!hover.includes("(greetings:greet name)") || !hover.includes("The greeting of NAME"))
  throw new Error(`the hover of greetings:greet: ${hover}`);
const offered = JSON.stringify(await pkg.request("textDocument/completion", at));
if (!offered.includes("greetings:with-greeting")) throw new Error("no completion of the library");

console.log("ok   a program and the editor find the site's own libraries");
await pkg.close();
