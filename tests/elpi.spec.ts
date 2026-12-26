import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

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

test("Elpi runs main, and underlines an error", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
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

  // A type error under the text, while typing.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("parent 1 2.\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
});
