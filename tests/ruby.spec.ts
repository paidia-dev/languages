import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///ruby/main.rb";
const PROGRAM = ["words = %w[ruby in the page]", 'puts words.map(&:capitalize).join(" ")', ""].join(
  "\n",
);

test.skip(
  !hasPackage("ruby"),
  "the Ruby package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Ruby runs a program, bounds a recursion, and shows a syntax error", async ({ page }) => {
  test.setTimeout(180_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("ruby"));

  await page.evaluate(({ uri, text }) => window.harness.editor("ruby", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-ruby");
  await expect(editor.locator(".pg-t-string, .pg-t-keyword").first()).toBeAttached();

  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  // The output arrives in chunks of the run's choosing: compare the text, not the chunks.
  const ran = (): Promise<{ status?: string; text: string }> =>
    editor.getAttribute("data-ran").then((attribute) => {
      const parsed = JSON.parse(attribute ?? "{}") as {
        status?: string;
        streamed?: { data: { text: string } }[];
      };
      return {
        ...(parsed.status === undefined ? {} : { status: parsed.status }),
        text: (parsed.streamed ?? []).map((i) => i.data.text).join(""),
      };
    });
  await expect.poll(async () => (await ran()).text, { timeout: 60_000 }).toBe("Ruby In The Page\n");
  expect((await ran()).status).toBe("ok");

  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("ruby", uri, text);
        const { streamed, result } = await window.harness.run("ruby", uri);
        return {
          status: result.status,
          streamed: JSON.stringify(streamed),
        };
      },
      { uri: `playground:///ruby/${name}.rb`, text },
    );

  // Endless recursion: of methods, which a program can rescue; through blocks, where the browser's
  // stack or a buffer of the module's ends first, and the run ends with the reason. The next run works.
  const rescued = await run(
    "deep",
    "def f(n) = f(n + 1)\nbegin\n  f(0)\nrescue SystemStackError\n  puts :rescued\nend\n",
  );
  expect(rescued.streamed).toContain("rescued");
  for (const method of ["each", "sort_by"]) {
    const nested = await run(
      `nested-${method}`,
      `def f(n) = [n].${method} { |x| [x].${method} { |y| f(y + 1) } }\nf(0)\n`,
    );
    expect(nested.status).toBe("error");
    expect(nested.streamed).toContain("stack level too deep");
  }
  const blocks = await run(
    "blocks",
    "def f(n) = n.zero? ? 0 : [n].sum { |x| 1 + f(x - 1) }\nputs f(200)\n",
  );
  expect(blocks.streamed).toContain("200");

  // A syntax error: Ruby's own message, under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("x = = 1\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});
