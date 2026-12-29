import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///forth/main.fth";
const PROGRAM = `: SQUARE ( n -- n*n ) DUP * ;
12 SQUARE .
1 2 OVER 1.5e
`;

test.skip(
  !hasPackage("forth"),
  "the forth package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Forth runs, shows its stack, says what is wrong and is checked as it is typed", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("forth"));
  await page.evaluate(({ uri, text }) => window.harness.editor("forth", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-forth");
  await expect(editor.locator(".pg-t-storage, .pg-t-keyword").first()).toBeAttached();

  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect
    .poll(() => editor.getAttribute("data-ran"), { timeout: 60_000 })
    .toContain('"cells":[{"value":"1"},{"value":"2"},{"value":"1"}]},{"title":"Floats"');
  const { streamed } = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    streamed: { data: { text: string } }[];
  };
  expect(streamed.map((i) => i.data.text).join("")).toBe("144 ");

  // An error found only once the library file is fetched and read, and one that stands in for memory
  // protection.
  for (const [message, program] of [
    ["Undefined word: foo", "REQUIRE ttester.fs foo"],
    ["Return stack overflow", ": F RECURSE 1 ; F"],
  ]) {
    const shown = await page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("forth", uri, text);
        const { streamed, result } = await window.harness.run("forth", uri);
        const items = [...streamed, ...(result.items ?? [])] as { data: unknown }[];
        return items.map((i) => (i.data as { text?: string }).text ?? "").join("");
      },
      { uri: "playground:///forth/errors.fth", text: `${program}\n` },
    );
    expect.soft(shown, program).toBe(`line 1: ${message}\n`);
  }

  // A warning under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("swa");
  await expect(editor.locator(".cm-lintRange-warning").first()).toBeAttached({ timeout: 30_000 });
});
