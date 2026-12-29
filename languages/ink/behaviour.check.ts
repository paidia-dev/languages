/**
 * Checks of the built package that the conformance kit does not make: the buttons of a story, one step
 * back and a new start, the values, a story without an end, the words and the places of the mistakes, the
 * map. Run under Node.js, in the world the sandbox frame gives a worker, by the `ink-behaviour` check:
 *
 *   node languages/ink/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";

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

/** What a page shows of a story: the items that it has, by their ids. */
class Page {
  shown = new Map<string, Item>();
  readonly #textDocument: { uri: string };
  constructor(story: string, more?: string) {
    const files = more === undefined ? [] : [{ name: "more.ink", text: more }];
    const context = { firstLine: 0, codeStart: 0, afterLength: 0, files };
    this.#textDocument = { uri: pkg.open(story, { context }) };
  }
  #show({ items, status }: { items: Item[]; status: string }) {
    for (const item of items)
      if (item.op === "clear") this.shown.delete(item.id ?? "");
      else this.shown.set(item.id ?? "", item);
    return status;
  }
  async run() {
    this.shown.clear();
    return this.#show(
      await pkg.produce({ textDocument: this.#textDocument, output: "story", trigger: "run" }),
    );
  }
  async press(title: string) {
    for (const [item, { actions }] of this.shown)
      for (const { id, title: said, args } of actions ?? [])
        if (said === title)
          return this.#show(
            await pkg.action({
              ...{ textDocument: this.#textDocument, output: "story", item, action: id },
              ...(args === undefined ? {} : { args }),
            }),
          );
    throw new Error(`no button ${title}: ${this.buttons}`);
  }
  get buttons() {
    return [...this.shown.values()].flatMap(({ actions = [] }) => actions.map((a) => a.title));
  }
  get text() {
    const texts = [...this.shown.values()].filter(({ kind }) => kind === "text/plain");
    return texts.map(({ data }) => data).join("");
  }
  get values() {
    return (this.shown.get("variables")?.data as { rows: unknown[][] } | undefined)?.rows;
  }
}

const SHOP = `VAR gold = 2
VAR next = -> street
LIST bag = (rope), lamp
VAR name = "Ada"
-> shop
=== shop ===
The shop is open. # bell
* {gold > 1} [Buy the lamp]
  ~ gold--
  ~ bag += lamp
  -> shop
+ [Leave] -> next
=== street
It rains.
-> END
`;
const shop = new Page(SHOP);
await shop.run();
expect("a line with its tag", shop.text, "The shop is open.  # bell\n");
expect("the open choices", shop.buttons, ["Buy the lamp", "Leave"]);
expect("a line is linked to its place", shop.shown.get("line-0")?.source, {
  start: { line: 6, character: 0 },
  end: { line: 6, character: 24 },
});
await shop.press("Buy the lamp");
expect("a choice taken once is gone", shop.buttons, ["Leave", "Back", "Start again"]);
expect("the values, as ink writes them", shop.values, [
  ["gold", 1],
  ["next", "-> street"],
  ["bag", "(rope, lamp)"],
  ["name", '"Ada"'],
]);
await shop.press("Leave");
expect(
  "the end",
  shop.text,
  "The shop is open.  # bell\nThe shop is open.  # bell\nIt rains.\nThe end. 2 choices made, the last: Leave\n",
);
await shop.press("Back");
expect("one step back", shop.buttons, ["Leave", "Back", "Start again"]);
await shop.press("Start again");
expect(
  "a new start",
  [shop.text, shop.buttons],
  ["The shop is open.  # bell\n", ["Buy the lamp", "Leave"]],
);

const DICE = "{RANDOM(1, 1000000)}\n";
const first = new Page(DICE);
await first.run();
const drawn = first.text;
await first.run();
expect("Run draws the same again", first.text, drawn);
await first.press("Start again");
expect("Start again draws anew", first.text !== drawn, true);

for (const [name, story, message] of [
  ["a story that tells without an end", "- (top)\nOn.\n-> top\n", /500 lines without a choice/],
  ["a story that turns in silence", "- (top)\n-> top\n", /goes on from here without an end/],
  ["a function that calls itself", "{f(1)}\n=== function f(x)\n~ return f(x)\n", /without an end/],
  ["a story that breaks off", "-> cave\n=== cave\nDark.\n", /^ran out of content/],
  ["a function from outside", "EXTERNAL beep()\n~ beep()\nHello\n", /external: 'beep'/],
] as const) {
  const page = new Page(story);
  const status = await page.run();
  const faults = (page.shown.get("faults")?.data ?? []) as { message: string }[];
  const [{ message: said } = { message: "" }] = faults;
  expect(name, said, message);
  expect(`${name}: how it ended`, status, "error");
}
const long = new Page(`* [${"a".repeat(98)}😀 and more] -> END\n`);
await long.run();
expect("a long choice is cut before an emoji, not in it", long.buttons[0], `${"a".repeat(98)}…`);

const parts = new Page("Hello\nINCLUDE more.ink\n-> cave\n", "\n=== cave\nDark.\n");
await parts.run();
expect(
  "one that breaks off in an included file: the line that includes it",
  ((parts.shown.get("faults")?.data ?? []) as { range: unknown; message: string }[]).map(
    ({ range, message }) => [range, message.slice(0, 20)],
  ),
  [[{ start: { line: 1, character: 8 }, end: { line: 1, character: 16 } }, "more.ink:3: ran out "]],
);
expect("and the next story runs", await new Page("Hello\n-> END\n").run(), "ok");

/** What the editor says, each as `<text at its place>: <message>`. */
async function told(text: string): Promise<string[]> {
  const found = await pkg.diagnostics(pkg.open(text));
  return found.map(({ range, message }) => {
    const line = text.split("\n")[range.start.line] ?? "";
    return `${line.slice(range.start.character, range.end.character)}: ${message}`;
  });
}
for (const [text, ...messages] of [
  [SHOP],
  ["😀 é -> nowhere\n", "-> nowhere: Divert target not found: '-> nowhere'"],
  ["-> nowhere\n", "-> nowhere: Divert target not found: '-> nowhere'"],
  ["  {gold} coins\n", "{gold} coins: Unresolved variable: gold"],
  ["TODO: more\nHello\n", "TODO: more: TODO: more"],
  ["Hello\n=== cave ===\nDark.\n", /^Dark\.: Apparent loose end/],
  ["INCLUDE far.ink\n", "far.ink: Failed to load: 'far.ink'."],
] as const) {
  const [pattern] = messages;
  expect(JSON.stringify(text), await told(text), pattern instanceof RegExp ? pattern : messages);
}

const MAPPED = `${SHOP.replace("-> END", "-> WEEKEND")}=== WEEKEND
VAR THE_END = -> shop
* [Again] -> THE_END
* [Home] -> END
`;
const map = await pkg.produce({
  ...{ textDocument: { uri: pkg.open(MAPPED) }, output: "map", trigger: "run" },
});
const { nodes, edges } = (map.items[0]?.data ?? {}) as {
  nodes: { id: string; range?: unknown }[];
  edges: { from: string; to: string }[];
};
expect(
  "the map: one arrow between two knots, none where a variable leads",
  edges.map(({ from, to }) => `${from || "start"} to ${to}`),
  ["start to shop", "shop to shop", "street to WEEKEND", "WEEKEND to -> END"],
);
expect(
  "each knot has its place",
  nodes.map(({ id, range }) => `${id} ${Boolean(range)}`),
  [" false", "shop true", "street true", "WEEKEND true", "-> END false"],
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
process.exit(0);
