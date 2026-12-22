import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///abella/main.thm";
const PROGRAM = `Kind nat type.
Type z nat.
Type s nat -> nat.
Define plus : nat -> nat -> nat -> prop by
  plus z N N ;
  plus (s M) N (s K) := plus M N K.
Query plus M N (s z).
Theorem plus_z : forall N, plus z N N.
search.
`;

test.skip(
  !hasPackage("abella"),
  "the Abella package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Abella checks a file, lists its theorems, answers hover, and underlines a failing command", async ({
  page,
}) => {
  test.setTimeout(300_000);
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
  await page.evaluate(() => window.harness.load("abella"));
  await page.evaluate(({ uri, text }) => window.harness.editor("abella", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-abella");
  // The grammar colours the text before and after activation.
  await expect(editor.locator("[class*=pg-t-]").first()).toBeAttached();

  // Run: the answers of the query, and that everything is proved.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /1 theorem proved/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    streamed: unknown[];
  };
  expect(ran.status).toBe("ok");
  expect(JSON.stringify(ran.streamed)).toContain("M = s z\\nN = z");

  const theorems = await page.evaluate(
    (uri) =>
      window.harness
        .run("abella", uri, "theorems")
        .then((r) => JSON.stringify([...r.streamed, ...(r.result.items ?? [])])),
    URI,
  );
  expect(theorems).toContain("plus_z");
  expect(theorems).toContain("forall N, plus z N N");

  const hover = await page.evaluate((uri) => window.harness.hover("abella", uri, 6, 7), URI);
  expect(JSON.stringify(hover)).toContain("nat -> nat -> nat -> prop");

  // A command that fails: Abella's message under it, while typing.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("Theorem wrong : plus z z (s z).\nsearch.\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});

test("Abella steps through a proof: the checked code, and the goals after each command", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await openPage(page, `${SITE}/abella.html`);
  const proof = page.locator("#proof");
  await expect(proof.locator(".cm-content")).toBeVisible();
  const stepButton = proof.getByRole("button", { name: "Step", exact: true });

  await stepButton.click();
  const checked = proof.locator(".cm-line .pg-checked");
  await expect(checked.last()).toHaveText("Kind nat type.", { timeout: 120_000 });
  for (const command of [
    "Type z nat.",
    "Type s nat -> nat.",
    "plus (s M) N (s K) := plus M N K.",
    "Theorem right_zero : forall M K, plus M z K -> plus K z M.",
    "induction on 1.",
    // The checked code of a line is one mark.
    "induction on 1. intros.",
  ]) {
    await stepButton.click();
    await expect(checked.last()).toHaveText(command);
  }
  // The goals follow: the hypotheses with their names, and what is to be proved.
  const goals = proof.locator(".pg-item-goals");
  await expect(goals).toContainText("IH");
  await expect(goals).toContainText("plus K z M");

  // Back one, and on again by the key.
  await proof.getByRole("button", { name: "Step back", exact: true }).click();
  await expect(checked.last()).toHaveText("induction on 1.");
  await proof.locator(".cm-content").click();
  await page.keyboard.press("Alt+n");
  await expect(checked.last()).toHaveText("induction on 1. intros.");
});
