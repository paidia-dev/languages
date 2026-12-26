import { expectVerdicts } from "./check-tests.ts";
import { expect, openHarness, test } from "./fixture.ts";
import { expectLongPrint } from "./long-print.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///nix/main.nix";
const PROGRAM = [
  "# Names and their lengths.",
  "let",
  "  lib = import <nixpkgs/lib>;",
  '  names = [ "ada" "grace" ];',
  "in",
  "lib.genAttrs names (name: lib.stringLength name)",
  "",
].join("\n");

/** A string of 17 Mi characters. */
const LONG_PROGRAM = `let twice = s: s + s; go = n: if n == 0 then "x" else twice (go (n - 1)); in
go 24 + go 20
`;

/** Tries an exponential number of ways. */
const ENDLESS = `builtins.match "(a*)*b" "${"a".repeat(40)}"\n`;

/** Nested as deep as Nix allows, on several of the engine's stacks. */
const DEEP = "let f = n: if n == 0 then 0 else 1 + f (n - 1); in f 9000\n";

test.skip(!hasPackage("nix"), "the nix package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("Nix evaluates with nixpkgs' lib, shows derivations and the parsed expression, recurses deep, stops an endless evaluation, answers hover and completion", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("nix"));

  await page.evaluate(({ uri, text }) => window.harness.editor("nix", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-nix");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  // Run: the value.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /grace/, { timeout: 90_000 });

  // The other outputs, each alone.
  const parts = await page.evaluate(async () => {
    const shown: Record<string, string> = {};
    const run = async (output: string, name: string, text: string) => {
      const uri = `playground:///nix/${name}.nix`;
      window.harness.open("nix", uri, text);
      const { streamed } = await window.harness.run("nix", uri, output);
      shown[name] = streamed.map((i) => (i.data as { text?: string }).text ?? "").join("");
    };
    await run("json", "json", '{ a = [ 1 true null ]; b.c = "é"; }\n');
    await run(
      "derivations",
      "derivation",
      'derivation { name = "x"; system = "x86_64-linux"; builder = "/bin/sh"; }\n',
    );
    await run("parsed", "parsed", "a: with a; b.c or 1\n");
    return shown;
  });
  expect(JSON.parse(parts["json"] ?? "")).toEqual({ a: [1, true, null], b: { c: "é" } });
  expect(parts["derivation"]).toContain("-x.drv");
  expect(parts["parsed"]).toBe("(a: (with a; (b).c or (1)))\n");

  // Recursion: the engine's own stack does not hold it.
  const deep = await page.evaluate(async (text) => {
    window.harness.open("nix", "playground:///nix/deep.nix", text);
    const { streamed } = await window.harness.run("nix", "playground:///nix/deep.nix");
    return streamed.map((i) => (i.data as { text?: string }).text ?? "").join("");
  }, DEEP);
  expect(deep).toContain("9000");

  // An endless evaluation ends with its worker when the document runs again.
  const stopped = await page.evaluate(async (endless) => {
    const uri = "playground:///nix/endless.nix";
    window.harness.open("nix", uri, endless);
    const first = window.harness.run("nix", uri);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const began = performance.now();
    window.harness.open("nix", uri, '"done"\n');
    const { streamed } = await window.harness.run("nix", uri);
    await first.catch(() => {});
    return {
      text: streamed.map((i) => (i.data as { text?: string }).text ?? "").join(""),
      ms: performance.now() - began,
    };
  }, ENDLESS);
  expect(stopped.text).toContain('"done"');
  expect(stopped.ms).toBeLessThan(30_000);

  // An error ends Nix: the test after it runs in a new evaluator.
  await expectVerdicts(page, "nix", "playground:///nix/check.nix", {
    code: "{ first = list: builtins.head list; }\n",
    tests: `let inherit (import ./main.nix) first; in
(import <nixpkgs/lib>).runTests {
  testNone = { expr = first [ ]; expected = null; };
  testTwo = { expr = first [ 1 2 ]; expected = 2; };
  testOne = { expr = first [ 1 ]; expected = 1; };
}
`,
    verdicts: [
      "FAIL testNone: 'builtins.head' called on an empty list",
      "FAIL testTwo: expected 2, got 1",
      "ok testOne",
    ],
    places: ["1 'builtins.head' called on an empty list"],
  });

  await expectLongPrint(page, "nix", "playground:///nix/long.nix", LONG_PROGRAM);

  // Hover: a builtin, `import`, with its documentation.
  const hover = await page.evaluate((uri) => window.harness.hover("nix", uri, 2, 10), URI);
  expect(JSON.stringify(hover)).toContain("Load, parse, and return the Nix expression");

  // Completion: a name of the document, then an error of the parser under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("++ nam");
  const options = page.locator(".cm-tooltip-autocomplete");
  await expect(options).toContainText("names", { timeout: 30_000 });
  await page.keyboard.press("Escape");
  await page.keyboard.type("es ++ ]");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeVisible({ timeout: 30_000 });
});
