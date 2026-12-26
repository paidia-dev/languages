import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///rocq/main.v";
const PROGRAM = "Definition double (n : nat) : nat := n + n.\n\nCompute double 21.\n";

test.skip(
  !hasPackage("rocq"),
  "the Rocq package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Rocq checks a document, and shows a diagnostic", async ({ page }) => {
  test.setTimeout(600_000);
  // What the packages' files take, without the harness page's own and the frame's copies (`blob:`).
  let bytes = 0;
  page.on("response", (response) => {
    if (new URL(response.url()).pathname.startsWith("/blobs/"))
      bytes += Number(response.headers()["content-length"] ?? 0);
  });
  const said: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "log") said.push(message.text());
  });
  await openHarness(page);
  // The sandbox cannot give a worker SharedArrayBuffer (D7), and Rocq needs none.
  expect(await page.evaluate(() => typeof SharedArrayBuffer)).toBe("undefined");
  const download = await page.evaluate(() => window.harness.load("rocq"));
  expect(download).toMatchObject({ runtime: "wasm" });

  await page.evaluate(({ uri, text }) => window.harness.editor("rocq", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-rocq");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: the whole document checked, the message of `Compute` printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /= 42/, { timeout: 300_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // None needed the Standard Library (24.7 MB), and all went well.
  const before = bytes;
  expect(before).toBeGreaterThan(14_000_000);
  expect(before).toBeLessThan(17_000_000);
  expect(said).toEqual([]);
  const required = await page.evaluate(async () => {
    const uri = "playground:///rocq/stdlib.v";
    window.harness.open("rocq", uri, "From Stdlib Require Import Arith.\nCheck Nat.add_comm.\n");
    return JSON.stringify((await window.harness.run("rocq", uri)).result);
  });
  expect(required).toContain("n + m = m + n");
  expect(bytes - before).toBeGreaterThan(24_000_000);

  // A type error: the server's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("Definition bad : nat := true.\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });
});
