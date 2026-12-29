/**
 * Checks of the built Beancount package that the conformance kit and the examples do not make. Run
 * under Node.js, in the world the sandbox frame gives a worker, by the `beancount-behaviour` check:
 *
 *   node languages/beancount/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { startPackage } from "@paidia/core/conformance";
import { itemsToText } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  const same = want instanceof RegExp ? want.test(String(got)) : isDeepStrictEqual(got, want);
  if (same) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}: ${JSON.stringify(got)}, wanted ${want instanceof RegExp ? want : JSON.stringify(want)}`,
    );
  }
}

const pkg = await startPackage(dir, { variant: 0 });

const OPEN = `2026-01-01 open Assets:Bank EUR
2026-01-01 open Assets:Bank-Two EUR
2026-01-01 open Assets:Bank:Savings EUR
2026-01-01 open Income:Café
`;
const LEDGER = `${OPEN}
2026-01-02 * "Café Süd" "Wages"
  Assets:Bank              1,000.00 EUR
  Income:Café

2026-01-03 * "Set aside"
  Assets:Bank:Savings          9.50 EUR
  Assets:Bank
`;

interface Place {
  line: number;
  character: number;
}
interface Request {
  output: string;
  at?: Place;
  args?: { query: string };
}
async function shown(text: string, { output, at, args }: Request) {
  const { items } = await pkg.produce({
    textDocument: { uri: pkg.open(text) },
    output,
    trigger: "run",
    ...(at ? { range: { start: at, end: at } } : {}),
    ...(args ? { args } : {}),
  });
  // Amounts are set below each other with spaces that do not break.
  return itemsToText(items).replaceAll("\u00a0", "_");
}

expect(
  "an account stands above those below it, with what they hold",
  await shown(LEDGER, { output: "balances" }),
  `account\tEUR
Assets\t1000.00
__Bank\t1000.00
____Savings\t9.50
Income\t-1000.00
__Café\t-1000.00
`,
);
const SPENT = `2026-01-01 open Assets:Bank
2026-01-01 open Expenses:Food:Fruit
2026-01-01 open Expenses:Home:Lamp
2026-01-01 open Expenses:Home:Chair

2026-01-02 *
  Expenses:Food:Fruit  5 EUR
  Assets:Bank
2026-01-03 *
  Expenses:Food:Fruit  4 CHF
  Assets:Bank
2026-01-04 * "A refund as large as the new lamp"
  Expenses:Home:Lamp   9 EUR
  Expenses:Home:Chair -9 EUR
`;
const drawn = await pkg.produce({
  textDocument: { uri: pkg.open(SPENT) },
  output: "expenses",
  trigger: "run",
});
expect(
  "a bar of the expenses, a picture for each currency, marks the account and what was booked to it and below",
  drawn.items.map((item) =>
    ("areas" in item ? (item.areas ?? []) : []).map(({ label, ranges }) => [
      label,
      ranges.map(({ start }) => start.line),
    ]),
  ),
  [
    [
      ["Expenses:Food: 4 CHF", [9]],
      ["Expenses:Food:Fruit: 4 CHF", [1, 9]],
    ],
    [
      ["Expenses:Food: 5 EUR", [6]],
      ["Expenses:Food:Fruit: 5 EUR", [1, 6]],
      ["Expenses:Home: 0 EUR", [12, 13]],
      ["Expenses:Home:Lamp: 9 EUR", [2, 12]],
      ["Expenses:Home:Chair: -9 EUR", [3, 13]],
    ],
  ],
);
expect(
  "a ledger that has only income",
  await shown(LEDGER, { output: "expenses" }),
  "The ledger has no expenses.\n",
);
const OF_THE_BANK = `Assets:Bank
date\tpayee\tnarration\tposition\tbalance
2026-01-02\tCafé Süd\tWages\t1000.00_EUR\t1000.00_EUR
2026-01-03\t\tSet aside\t-9.50_EUR\t990.50_EUR
`;
expect(
  "the journal is of the account of the line",
  await shown(LEDGER, { output: "journal", at: { line: 11, character: 0 } }),
  OF_THE_BANK,
);
expect(
  "a line without an account gives every entry",
  await shown(LEDGER, { output: "journal", at: { line: 5, character: 3 } }),
  /^date\tpayee\tnarration\taccount\tposition\n(?:.+\n){4}$/,
);
expect(
  "a page's own query",
  await shown(LEDGER, { output: "query", args: { query: "SELECT count(*) AS n" } }),
  "n\n4\n",
);
expect(
  "a query that is wrong",
  await shown(LEDGER, { output: "query", args: { query: "SELECT nothing" } }),
  /nothing/,
);
expect(
  "a query of the ledger that is wrong, at its line",
  await shown(`${LEDGER}\n2026-01-04 query "food" "SELECT nothing"\n`, { output: "query" }),
  /^food\n14:1 error: .*nothing/,
);
expect(
  "a ledger with an entry that cannot be read has its error alone",
  await shown(LEDGER.replace("9.50", "9.5.0"), { output: "balances" }),
  /^11:\d+ error: .*\n$/,
);

/** What the editor says, each as `<text at its place>: <message>`. */
async function told(text: string): Promise<string[]> {
  const found = await pkg.diagnostics(pkg.open(text));
  return found.map(({ range: { start, end }, message }) => {
    const line = text.split("\n")[start.line] ?? "";
    return `${line.slice(start.character, start.line === end.line ? end.character : undefined)}: ${message}`;
  });
}
expect(
  "an error at the account that it names, behind letters of two bytes",
  await told(`${OPEN}\n2026-01-02 * "Café"\n  Income:Café  1.00 EUR\n  Assets:Cash\n`),
  ["Assets:Cash: Account Assets:Cash was never opened"],
);
expect(
  "an error of an entry at its first line",
  await told(`${OPEN}\n2026-01-02 * "Café"\n  Income:Café  1.00 EUR\n  Assets:Bank  1.00 EUR\n\n`),
  ['2026-01-02 * "Café": Transaction does not balance: residual 2.00 EUR'],
);
expect(
  "a word that does not belong, behind letters of two and four bytes",
  await told(`${OPEN}\n2026-01-02 * "Café 😀" nonsense\n  Income:Café  1.00 EUR\n  Assets:Bank\n`),
  /^nonsense: /,
);

async function offered(line: string): Promise<string[]> {
  const text = `${LEDGER}\n${line}`;
  const position = { line: text.split("\n").length - 1, character: line.length };
  const items = (await pkg.request("textDocument/completion", {
    textDocument: { uri: pkg.open(text) },
    position,
  })) as { label: string; textEdit: { newText: string; range: { start: Place } } }[];
  return items.map(({ textEdit: { newText, range } }) =>
    (line.slice(0, range.start.character) + newText).trim(),
  );
}
const includes = async (name: string, line: string, want: string) => {
  const all = await offered(line);
  expect(name, all.includes(want) || all.slice(0, 5), true);
};
await includes("the rest of an account", "  Assets:Ba", "Assets:Bank-Two");
await includes("a payee of two words", '2026-01-04 * "Café S', '2026-01-04 * "Café Süd');
await includes(
  "a column in a query",
  '2026-01-04 query "q" "SELECT acc',
  '2026-01-04 query "q" "SELECT account',
);

const uri = pkg.open(LEDGER);
const [edit] = (await pkg.request("textDocument/formatting", {
  textDocument: { uri },
  options: { tabSize: 2, insertSpaces: true },
})) as { newText: string }[];
expect("Format sets the amounts below each other", edit?.newText, /Bank {10}1000\.00 EUR\n/);
const references = (await pkg.request("textDocument/references", {
  textDocument: { uri },
  position: { line: 0, character: 20 },
  context: { includeDeclaration: true },
})) as { range: { start: Place } }[];
expect(
  "the uses of an account",
  references.map(({ range }) => range.start.line),
  [0, 6, 11],
);

pkg.close();
process.exit(failed ? 1 : 0);
