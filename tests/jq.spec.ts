import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///jq/main.jq";
const PROGRAM = `[{ name: "Ada", born: 1815 }, { name: "Grace", born: 1906 }]
| map(select(.born > 1900) | .name)
`;

test.skip(!hasPackage("jq"), "the jq package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("a jq filter runs, names what is wrong with it at its place, and is completed", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openHarness(page);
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

  // A filter that never ends its calls.
  const deep = await page.evaluate(async () => {
    const uri = "playground:///jq/deep.jq";
    window.harness.open("jq", uri, "def f: 1 + f; f\n");
    const { streamed, result } = await window.harness.run("jq", uri);
    return { status: result.status, items: JSON.stringify([...streamed, ...(result.items ?? [])]) };
  });
  expect(deep.status).toBe("error");
  expect(deep.items).toContain("jq: error: ");

  // An error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("| group_b");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});
