import { expect, openHarness, test } from "./fixture.ts";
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

/** Tries an exponential number of ways. */
const ENDLESS = `builtins.match "(a*)*b" "${"a".repeat(40)}"\n`;

/** Nested as deep as Nix allows, on several of the engine's stacks. */
const DEEP = "let f = n: if n == 0 then 0 else 1 + f (n - 1); in f 9000\n";

test.skip(!hasPackage("nix"), "the nix package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("Nix evaluates with nixpkgs' lib, recurses deep, stops an endless evaluation, and shows an error", async ({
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

  // An error of the parser, under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("++ names ++ ]");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeVisible({ timeout: 30_000 });
});
