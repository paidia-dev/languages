import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///typst/main.typ";
const DOCUMENT = [
  "#set page(width: 10cm, height: auto, margin: 1cm)",
  "= Title",
  "Some text, and #lorem(4).",
  "== Part",
  '#let total = 1 + "two"',
  "",
].join("\n");

test.skip(
  !hasPackage("typst"),
  "the Typst package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Typst draws pages, underlines an error, and leaves out a text without an end", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("typst"));

  await page.evaluate(({ uri, text }) => window.harness.editor("typst", uri, text), {
    uri: URI,
    text: DOCUMENT,
  });
  const editor = page.locator("#editor-typst");
  // The grammar colours the text before and after activation.
  await expect(editor.locator("[class*=pg-t-]").first()).toBeAttached();

  // The error: a string cannot be added to a number, underlined by the compiler.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 180_000 });

  const fixed = DOCUMENT.replace('1 + "two"', "1 + 2");
  await page.evaluate(({ uri, text }) => window.harness.editor("typst", uri, text), {
    uri: "playground:///typst/fixed.typ",
    text: fixed,
  });
  const ok = await page.evaluate(
    (uri) => window.harness.run("typst", uri, "run"),
    "playground:///typst/fixed.typ",
  );
  expect(ok.result.status).toBe("ok");
  const svg = (ok.result.items ?? []).find((i: { kind: string }) => i.kind === "image/svg+xml");
  expect(String(svg?.data)).toMatch(/<use [^>]*xlink:href="#g[0-9A-F]+"/);

  // A formula needs the package's math font: without it Typst fails with "no font could be found".
  const formula = "playground:///typst/formula.typ";
  await page.evaluate(({ uri, text }) => window.harness.editor("typst", uri, text), {
    uri: formula,
    text: "#set page(width: 8cm, height: auto)\n$ sum_(k=1)^n k = (n (n + 1)) / 2 $\n",
  });
  const math = await page.evaluate((uri) => window.harness.run("typst", uri, "run"), formula);
  expect(math.result.status, JSON.stringify(math.result)).toBe("ok");
  const drawn = (math.result.items ?? []).find((i: { kind: string }) => i.kind === "image/svg+xml");
  expect(String(drawn?.data)).toMatch(/<use [^>]*xlink:href="#g[0-9A-F]+"/);

  // One worker checks every text in turn. The framework leaves out the one that holds it up, and the
  // run of another goes on.
  await page.clock.install();
  const loop = (body: string) => `for i in range(9999) { ${body} }`;
  const other = page.evaluate(
    ({ slow, uri }) => {
      window.harness.open("typst", "playground:///typst/slow.typ", slow);
      return window.harness.run("typst", uri, "run");
    },
    { slow: `#${loop(loop(loop("")))}\n`, uri: formula },
  );
  await page.waitForTimeout(1000);
  // In steps, with a word from each frame between them: the page asks its frame whether it lives and gives it
  // six seconds of this clock, and the frame answers in real time (the framework's D231).
  for (let second = 0; second < 31; second++) {
    await page.clock.runFor(1000);
    await Promise.all(page.frames().map((frame) => frame.evaluate(() => 0)));
  }
  expect((await other).result.status).toBe("ok");
});
