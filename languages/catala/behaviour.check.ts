/**
 * Checks of the built Catala package that the conformance kit and the examples do not make. Run under
 * Node.js, in the world the sandbox frame gives a worker, by the `catala-behaviour` check:
 *
 *   node languages/catala/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { startPackage } from "@paidia/core/conformance";
import { itemsToText } from "@paidia/protocol";
import type { ServerDiagnostic } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  const same = want instanceof RegExp ? want.test(String(got)) : isDeepStrictEqual(got, want);
  if (same) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${want}`);
  }
}

const pkg = await startPackage(dir, { variant: 0 });

const law = (code: string) => `# A law\n\n## Article 1. All\n\n\`\`\`catala\n${code}\`\`\`\n`;
const FEE = law(`declaration scope Fee:
  input days content integer
  output fee content money
  output span content Period.Period

scope Fee:
  assertion days > 0
  definition fee equals $2.00 * decimal of days
  definition span equals Period.Period {
    -- begin: Date.first_day_of_month of |2027-02-03|
    -- end: |2027-03-01|
  }

#[test]
declaration scope Total:
  output total content money

scope Total:
  definition total equals (output of Fee with { -- days: 3 }).fee + $1.00
`);

async function shown(text: string, output: string): Promise<string> {
  const textDocument = { uri: pkg.open(text) };
  const { status, items } = await pkg.produce({ textDocument, output, trigger: "run" });
  return `${status}\n${itemsToText(items)}`;
}
expect(
  "a value that a scope is only a part of is the value",
  await shown(FEE, "result"),
  "ok\nTotal\n  total = $7.00\n",
);
expect(
  "the steps are the law's own, without those inside the library",
  await shown(FEE, "why"),
  `ok
Total
  total = $7.00 · Article 1. All
    Fee
      days = 3
      fee = $6.00 · Article 1. All
      span · Article 1. All
        begin = 2027-02-01
        end = 2027-03-01
        first_day_of_month = 2027-02-01
      An assertion holds
`,
);
expect(
  "an assertion that fails",
  await shown(FEE.replace("-- days: 3", "-- days: 0"), "why"),
  /^error\n(?:.*\n)*.*An assertion fails\n12:3 error: .* an assertion doesn't hold/,
);
expect(
  "no scope to run",
  await shown(FEE.replace("#[test]\n", ""), "result"),
  /^ok\nNo scope runs/,
);

/** The place of `word` in `text`, `by` characters further. */
function place(text: string, word: string, by = 1) {
  const lines = text.slice(0, text.indexOf(word) + by).split("\n");
  return { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
}
const textDocument = { uri: pkg.open(FEE) };
const ask = (method: string, word: string, more = {}) =>
  pkg.request(method, { textDocument, position: place(FEE, word), ...more });

const [library] = (await ask("textDocument/definition", "Period {")) as { uri: string }[];
const source = (await pkg.request("workspace/textDocumentContent", {
  uri: library?.uri ?? "",
})) as {
  text: string;
} | null;
expect("a definition in the library, with its text", source?.text, /declaration structure Period:/);

const references = (await ask("textDocument/references", "days content", {
  context: { includeDeclaration: true },
})) as { uri: string }[];
expect(
  "the uses of a name, in the page's document",
  references.map((r) => r.uri),
  Array(references.length).fill(textDocument.uri),
);
const renamed = (await ask("textDocument/rename", "days content", { newName: "nights" })) as {
  changes: Record<string, unknown[]>;
};
expect("a name changed at each of its uses", renamed.changes[textDocument.uri]?.length, 4);

const twice = law("declaration scope A:\n  output x content integer\n  output x content money\n");
const [error] = await pkg.diagnostics(pkg.open(twice));
const { message, relatedInformation: [first] = [] } = error as ServerDiagnostic;
expect(
  "an error leads to its other place",
  `${message}. ${first?.message}, line ${first?.location.range.start.line}`,
  'Variable name "x" already used. Second use, line 7',
);

pkg.close();
process.exit(failed ? 1 : 0);
