import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///elpi/main.elpi";
const PROGRAM = `% Relates a parent and a child.
pred parent o:string, o:string.
parent "tom" "bob".
parent "tom" "liz".
parent "bob" "ann".

pred grandparent o:string, o:string.
grandparent X Z :- parent X Y, parent Y Z.

main :- print "hello".

% ?- parent "tom" Child.
% ?- grandparent Who "ann".
% ?- parent "ann" X.
`;

test.skip(
  !hasPackage("elpi"),
  "the Elpi package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

interface Streamed {
  kind: string;
  data: unknown;
}

test("Elpi runs main, answers queries as tables, answers hover and completion, and underlines an error", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("elpi"));
  await page.evaluate(({ uri, text }) => window.harness.editor("elpi", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-elpi");
  // The grammar colours the text before and after activation.
  await expect(editor.locator("[class*=pg-t-]").first()).toBeAttached();

  // Run: what main prints, then each query echoed, its answers as a table.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /false\./, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    streamed: Streamed[];
  };
  expect(ran.status).toBe("ok");
  const printed = JSON.stringify(ran.streamed);
  expect(printed).toContain("hello\\n");
  expect(printed).toContain('{"columns":["Child"],"rows":[["bob"],["liz"]]}');
  expect(printed).toContain('{"columns":["Who"],"rows":[["tom"]]}');

  // A type error: status error, with Elpi's message at its place.
  const broken = await page.evaluate(async () => {
    const uri = "playground:///elpi/broken.elpi";
    window.harness.open("elpi", uri, 'pred p o:int.\np "a".\n');
    const { result } = await window.harness.run("elpi", uri);
    return { status: result.status, text: JSON.stringify(result.items) };
  });
  expect(broken.status).toBe("error");
  expect(broken.text).toContain("has type string but p expects an argument of type int");
  expect(broken.text).toContain('"start":{"line":1,"character":2}');

  await expectLongPrint(
    page,
    "elpi",
    "playground:///elpi/long.elpi",
    [
      "pred twice i:int, i:string, o:string.",
      "twice 0 S S :- !.",
      "twice N S R :- M is N - 1, T is S ^ S, twice M T R.",
      `main :- twice 20 "${"x".repeat(LONG / 2 ** 20)}" S, print S.`,
      "",
    ].join("\n"),
  );

  // Hover: a predicate of the program, with its types.
  const hover = await page.evaluate((uri) => window.harness.hover("elpi", uri, 7, 22), URI);
  expect(JSON.stringify(hover)).toContain("parent");

  // Completion: the program's own predicate, and Elpi's.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("gran");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("grandparent", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace");

  // A type error under the text, while typing.
  await page.keyboard.insertText("parent 1 2.\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
