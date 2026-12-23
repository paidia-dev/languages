import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectVerdicts } from "./check-tests.ts";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///ruby/main.rb";
const PROGRAM = ["words = %w[ruby in the page]", 'puts words.map(&:capitalize).join(" ")', ""].join(
  "\n",
);

test.skip(
  !hasPackage("ruby"),
  "the Ruby package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Ruby runs a program, answers hover and completion, and shows a syntax error", async ({
  page,
}) => {
  test.setTimeout(180_000);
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

  const run = (name: string, text: string, output = "run") =>
    page.evaluate(
      async ({ uri, text, output }) => {
        window.harness.open("ruby", uri, text);
        const { streamed, result } = await window.harness.run("ruby", uri, output);
        return {
          status: result.status,
          streamed: JSON.stringify(streamed),
          result: JSON.stringify(result),
        };
      },
      { uri: `playground:///ruby/${name}.rb`, text, output },
    );

  // An uncaught exception: what was printed, Ruby's message with its hint, a diagnostic.
  const boom = await run("boom", 'puts "before"\n[1, 2].summ\n');
  expect(boom.status).toBe("error");
  expect(boom.streamed).toContain("before");
  expect(boom.streamed).toContain("main.rb:2:in '<main>': undefined method 'summ'");
  expect(boom.streamed).toContain("Did you mean?  sum");
  expect(boom.result).toContain("application/vnd.playground.diagnostics+json");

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

  await expectLongPrint(page, "ruby", "playground:///ruby/long.rb", `print "x" * ${LONG}\n`);

  await expectVerdicts(page, "ruby", "playground:///ruby/check.rb", {
    code: "def total(xs)\n  xs.fetch(0)\nend\n",
    tests: [
      'require "minitest/autorun"',
      "class TotalTest < Minitest::Test",
      "  def test_one = assert_equal(1, total([1]))",
      "  def test_none = total([])",
      "  def test_two = assert_equal(3, total([1, 2]))",
      "end",
      "",
    ].join("\n"),
    verdicts: [
      "ok test_one",
      "FAIL test_none: index 0 outside of array bounds: 0...0 (IndexError)",
      "FAIL test_two: Expected: 3\n  Actual: 1",
    ],
  });

  // The outputs that do not run the program.
  const types = await run("types", "class Point\n  def x = 1\nend\nPoint.new.x\n", "types");
  expect(types.result).toContain("def x: -> Integer");
  expect((await run("bytecode", "puts 1\n", "bytecode")).result).toContain("mid:puts");
  expect((await run("tree", "puts 1\n", "tree")).result).toContain("Call puts");

  // Hover: a method's signature and Ruby's documentation, once the types are there.
  const hover = () => page.evaluate((uri) => window.harness.hover("ruby", uri, 1, 13), URI);
  await expect
    .poll(async () => JSON.stringify(await hover()), { timeout: 60_000 })
    .toContain("With a block given");

  // Completion: the methods of a string.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("words.first.upc");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("upcase", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  // Typed: WebKit loses a line of several inserted at once right after the popup.
  await page.keyboard.type("\nx = = 1\n");

  // A syntax error: Ruby's own message, under the text.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
