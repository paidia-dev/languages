import { expectVerdicts } from "./check-tests.ts";
import { expect, openHarness, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";
import { openPage } from "@paidia/core/testing";

const URI = "playground:///rocq/main.v";
const PROGRAM = "Definition double (n : nat) : nat := n + n.\n\nCompute double 21.\n";

test.skip(
  !hasPackage("rocq"),
  "the Rocq package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Rocq checks a document, answers hover, and shows a diagnostic", async ({ page }) => {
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

  await expectVerdicts(page, "rocq", "playground:///rocq/check.v", {
    code: "Theorem right : forall n, n + 0 = n.\nProof. induction n; simpl; congruence. Qed.\nTheorem gap : 1 = 1.\nProof. Admitted.\n",
    tests: "Theorem right : forall n, n + 0 = n. Admitted.\nTheorem gap : 1 = 1. Admitted.\n",
    verdicts: ["ok right", "FAIL gap: It has no proof: it is an axiom, or admitted."],
  });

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

  // Hover: the server's answer for `double`.
  const hover = await page.evaluate((uri) => window.harness.hover("rocq", uri, 2, 10), URI);
  expect(JSON.stringify(hover)).toContain("double");

  // A type error: the server's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("Definition bad : nat := true.\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });
});

test("Rocq steps through a proof: the checked code, what is still checked, goals with tags", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.setTimeout(600_000);
  await page.addInitScript(() => {
    // Frames in which a bar of what is still being checked is drawn beside a line, in any
    // shadow root (the gutter's hidden spacer holds one with no height).
    const seen = { bars: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const drawn = (root: ParentNode): boolean =>
      [...root.querySelectorAll(".pg-checking-bar")].some(
        (bar) => bar.getBoundingClientRect().height > 0,
      ) || [...root.querySelectorAll("*")].some((e) => e.shadowRoot && drawn(e.shadowRoot));
    const tick = () => {
      if (drawn(document)) seen.bars++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await openPage(page, `${FULL}/rocq.html`);
  const proof = page.locator("#proof");
  await expect(proof.locator(".cm-content")).toBeVisible();
  const stepButton = proof.getByRole("button", { name: "Step", exact: true });

  // Step: the first sentence is checked, then the next two.
  await stepButton.click();
  const checked = proof.locator(".cm-line .pg-checked");
  await expect(checked.first()).toHaveText("Lemma add_zero : forall n : nat, n + 0 = n.", {
    timeout: 300_000,
  });
  await stepButton.click();
  await expect(checked.last()).toHaveText("Proof.");
  await stepButton.click();
  await expect(checked.last()).toHaveText("intros n.");
  // Back one, and on again by the key.
  await proof.getByRole("button", { name: "Step back", exact: true }).click();
  await expect(checked.last()).toHaveText("Proof.");
  await proof.locator(".cm-content").click();
  await page.keyboard.press("Alt+n");
  await expect(checked.last()).toHaveText("intros n.");

  // The slow lemma kept the server checking for a while: its bar was drawn.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { seen: { bars: number } }).seen.bars))
    .toBeGreaterThan(0);

  // The goals follow the step, each name a tag whose detail Rocq gives.
  const goals = proof.locator(".pg-item-goals");
  await expect(goals).toContainText("n : nat");
  const nat = proof
    .getByRole("group", { name: "Terms with details" })
    .first()
    .getByRole("button", { name: "nat", exact: true })
    .first();
  await nat.click();
  await expect(proof.locator(".pg-item-goals + .pg-tag-detail")).toContainText("nat : Set");
});
