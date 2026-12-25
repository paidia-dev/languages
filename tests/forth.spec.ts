import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///forth/main.fth";
const PROGRAM = `: SQUARE ( n -- n*n ) DUP * ;
12 SQUARE .
1 2 OVER 1.5e
`;
const LONG_PROGRAM = `: LONG ${LONG / 64} 0 DO ." ${"x".repeat(64)}" LOOP ;
LONG
`;

test.skip(
  !hasPackage("forth"),
  "the forth package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Forth runs, shows its stack, says what is wrong and is checked as it is typed", async ({
  page,
  browserName,
}) => {
  test.setTimeout(120_000);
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
    .toMatch(/\["top",1,"\$1"\],\["1",2,"\$2"\],\["2",1,"\$1"\].*\["top",1.5\]/);
  const { streamed } = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    streamed: { data: { text: string } }[];
  };
  expect(streamed.map((i) => i.data.text).join("")).toBe("144 ");

  // Gforth's errors, also the ones that stand in for memory protection. Playwright's headless
  // Chromium lacks V8's handler of memory faults, so a real one ends its page there; the check
  // under Node.js has it.
  for (const [message, program] of [
    ["Undefined word: foo", "1 foo"],
    ["Division by zero", "1 0 MOD"],
    ["Stack underflow", "DROP"],
    ["Return stack overflow", ": F RECURSE 1 ; F"],
    ["Invalid memory address", "0 @"],
    ...(browserName === "chromium" ? [] : [["Invalid memory address", "-1 @"]]),
    ["Control structure mismatch", ": F IF 1 ;"],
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

  await expectLongPrint(page, "forth", "playground:///forth/long.fth", LONG_PROGRAM);

  const hover = await page.evaluate((uri) => window.harness.hover("forth", uri, 0, 23), URI);
  expect(JSON.stringify(hover)).toContain("x -- x x");

  // Completion of a word, in small letters as it is typed; then a warning under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("swa");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("swap", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lintRange-warning").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
