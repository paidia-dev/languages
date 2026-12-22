import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///jq/main.jq";
const PROGRAM = `[{ name: "Ada", born: 1815 }, { name: "Grace", born: 1906 }]
| map(select(.born > 1900) | .name)
`;

test.skip(!hasPackage("jq"), "the jq package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("a jq filter runs, names what is wrong with it at its place, and is completed", async ({
  page,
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
  await page.evaluate(() => window.harness.load("jq"));
  await page.evaluate(({ uri, text }) => window.harness.editor("jq", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-jq");
  await expect(editor.locator(".pg-t-string-expression").first()).toBeAttached();

  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect.poll(() => editor.getAttribute("data-ran"), { timeout: 60_000 }).toContain("Grace");

  // Errors while it compiles and while it runs, and a filter that never ends its calls.
  for (const [message, filter] of [
    ["jq: error: nothing/0 is not defined at <top-level>, line 1, column 5:", "1 | nothing"],
    ['jq: error (at <stdin>:0): string ("a") and number (1) cannot be subtracted', '"a" - 1'],
    ["jq: error: ", "def f: 1 + f; f"],
  ]) {
    const { status, shown } = await page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("jq", uri, text);
        const { streamed, result } = await window.harness.run("jq", uri);
        const items = [...streamed, ...(result.items ?? [])] as { data: unknown }[];
        return {
          status: result.status,
          shown: items.map((i) => (i.data as { text?: string }).text ?? "").join(""),
        };
      },
      { uri: "playground:///jq/errors.jq", text: `${filter}\n` },
    );
    expect.soft(status, filter).toBe("error");
    expect.soft(shown, filter).toContain(message);
  }

  await expectLongPrint(page, "jq", "playground:///jq/long.jq", `"x" * ${LONG}\n`);

  const hover = await page.evaluate((uri) => window.harness.hover("jq", uri, 1, 7), URI);
  expect(JSON.stringify(hover)).toContain("select(f)");

  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("| group_b");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("group_by", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
