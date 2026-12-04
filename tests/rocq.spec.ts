import { FULL, hasPackage } from "./sites.ts";
import { expect, test } from "@playwright/test";

const SITE = FULL;
const URI = "playground:///rocq/main.v";
const PROGRAM = "Definition double (n : nat) : nat := n + n.\n\nCompute double 21.\n";

test.skip(
  !hasPackage("rocq"),
  "the Rocq package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Rocq checks a document, answers hover, and shows a diagnostic", async ({ page }) => {
  test.setTimeout(600_000);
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
  await page.goto(`${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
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

  // A failing proof: status error, with the server's error as a diagnostic.
  const failed = await page.evaluate(async () => {
    const uri = "playground:///rocq/fail.v";
    window.harness.open(
      "rocq",
      uri,
      "Lemma wrong : forall n : nat, n + 1 = n.\nProof. intros n. reflexivity. Qed.\n",
    );
    const { result } = await window.harness.run("rocq", uri);
    return { status: result.status, text: JSON.stringify(result) };
  });
  expect(failed.status).toBe("error");
  expect(failed.text).toContain("diagnostics+json");

  // Hover: the server's answer for `double`.
  const hover = await page.evaluate((uri) => window.harness.hover("rocq", uri, 2, 10), URI);
  expect(JSON.stringify(hover)).toContain("double");

  // A type error: the server's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("Definition bad : nat := true.\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
