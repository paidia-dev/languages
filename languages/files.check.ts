/**
 * What the checks of the languages that read the files beside the code share (docs/plan.md L91): what
 * a program and its files give at a run, and what the editor marks. The conformance kit holds the
 * editor to the rest: files that come, change and go (`documentContext`).
 */
import { startPackage } from "@paidia/core/conformance";

export interface Case {
  name: string;
  code: string;
  files: { name: string; text: string }[];
  /** The case's runs are of this session, with those of the other cases that name it. */
  session?: string;
  /** The tests that the page has: the output `check` runs, not `run`. */
  tests?: string;
  /** The status, then what the program printed, then a line for each place (`at 2:5 message`, from 1). */
  runs?: string | RegExp;
  /** A line for each place that the editor marks: nothing for a program without fault. */
  marks?: string | RegExp;
  /** Where the editor's "go to definition" at a place of the code leads: `answer.py 1:5`, both from 1. */
  leads?: { line: number; character: number; to: string };
}

interface Place {
  range: { start: { line: number; character: number } };
  message: string;
}

const placesOf = (places: readonly Place[]) =>
  places.map(
    ({ range: { start }, message }) => `at ${start.line + 1}:${start.character + 1} ${message}`,
  );

/**
 * Runs the cases one after the other, and ends the process: 0 if each gave what it says. A package with
 * another language server for other browsers has `variants` of it, and each is asked for its marks.
 */
export async function checkFiles(
  dir: string | undefined,
  extension: string,
  cases: Case[],
  variants = 1,
) {
  if (!dir) throw new Error("usage: files.check.ts <package-dir>");
  let failed = await checkVariant(dir, extension, cases, 0);
  const marks = cases.map(({ runs: _, leads: __, ...one }) => one);
  for (let v = 1; v < variants; v++) failed += await checkVariant(dir, extension, marks, v);
  process.exit(failed === 0 ? 0 : 1);
}

async function checkVariant(dir: string, extension: string, cases: Case[], variant: number) {
  const pkg = await startPackage(dir, { variant, ...(variant > 0 ? { roles: ["lsp"] } : {}) });
  let failed = 0;
  const expect = (name: string, got: string, right: string | RegExp) => {
    const ok = typeof right === "string" ? got === right : right.test(got);
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n${got}`}`);
  };
  for (const [
    index,
    { name, code, files, session, tests, runs, marks, leads },
  ] of cases.entries()) {
    if (runs !== undefined) {
      const got = await pkg
        .run(code, {
          files,
          timeoutMs: 120_000,
          ...(session === undefined ? {} : { session }),
          ...(tests === undefined ? {} : { tests }),
        })
        .then(
          ({ status, stdout, stderr, diagnostics, verdicts }) =>
            [
              status,
              `${stdout}${diagnostics.length > 0 ? "" : stderr}`.trimEnd(),
              ...verdicts.map((v) => `${v.ok ? "ok" : "FAIL"} ${v.name}`),
              ...placesOf(diagnostics),
            ]
              .filter((line) => line !== "")
              .join("\n"),
          (error: Error) => String(error),
        );
      expect(`${name}: the run`, got, runs);
    }
    if (marks !== undefined) {
      const context = { files, firstLine: 0, codeStart: 0, afterLength: 0 };
      const uri = pkg.open(code, { uri: `playground:///files-${index}/main${extension}`, context });
      const found = await pkg.diagnostics(uri, { timeoutMs: 120_000 });
      expect(`${name}: the editor`, placesOf(found).join("\n"), marks);
      if (leads !== undefined) {
        const position = { line: leads.line - 1, character: leads.character - 1 };
        const asked = { textDocument: { uri }, position };
        const answer = await pkg.request("textDocument/definition", asked);
        // A place, or a link to one: a page takes both.
        const [found] = [answer ?? []].flat() as (
          | { uri: string; range: Place["range"] }
          | { targetUri: string; targetSelectionRange: Place["range"] }
        )[];
        const place =
          found && "targetUri" in found
            ? { uri: found.targetUri, range: found.targetSelectionRange }
            : found;
        const { start } = place?.range ?? { start: { line: -1, character: -1 } };
        const file = place?.uri.replace(uri.replace(/[^/]*$/, ""), "");
        const got = `${file} ${start.line + 1}:${start.character + 1}`;
        expect(`${name}: the definition`, got, leads.to);
      }
      pkg.notify("textDocument/didClose", { textDocument: { uri } });
    }
  }
  await pkg.close();
  return failed;
}
