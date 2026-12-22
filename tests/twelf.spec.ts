import { expect, test } from "@playwright/test";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///twelf/main.elf";
const PROGRAM = `nat : type.
z : nat.
s : nat -> nat.

plus : nat -> nat -> nat -> type.
%mode plus +M +N -K.
plus-z : plus z N N.
plus-s : plus (s M) N (s K) <- plus M N K.
%worlds () (plus _ _ _).
%total M (plus M _ _).

%query 1 * plus (s z) (s z) K.
`;

test.skip(
  !hasPackage("twelf"),
  "the Twelf package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

// Twelf checks and runs no program, so no step prints more than a message holds.
test("Twelf checks a signature, shows answers and theorems apart, answers hover and completion, and marks an error", async ({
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
  await page.goto(`${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("twelf"));

  await page.evaluate(({ uri, text }) => window.harness.editor("twelf", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-twelf");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword").first()).toBeAttached();

  // Run: the declarations with the types Twelf reconstructed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /plus-s : \{M:nat\}/, { timeout: 90_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // The other outputs, each alone: the answers of the query, and what was proved.
  const parts = await page.evaluate(async (uri) => {
    const text = async (output: string) =>
      (await window.harness.run("twelf", uri, output)).streamed
        .map((i) => (i.data as { text: string }).text)
        .join("");
    return [await text("answers"), await text("theorems")];
  }, URI);
  expect(parts[0]).toContain("Solution 1 ----------\nK = s (s z).\n");
  expect(parts[0]).not.toContain("nat : type.");
  expect(parts[1]).toContain("%total M (plus M _ _).\n");
  expect(parts[1]).not.toContain("Solution");

  // Hover: a constant with its declaration.
  const hover = await page.evaluate((uri) => window.harness.hover("twelf", uri, 7, 2), URI);
  expect(JSON.stringify(hover)).toContain("plus-s : {M:nat} {N:nat} {K:nat}");

  // Completion: a constant of the signature.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("two : pl");
  const options = page.locator(".cm-tooltip-autocomplete");
  await expect(options).toContainText("plus-s", { timeout: 30_000 });
  await page.keyboard.press("Escape");

  // An error: Twelf's own, under the term, without a run.
  await page.keyboard.type("us z z nothing.\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toHaveText("nothing", {
    timeout: 30_000,
  });

  expect(violations, violations.join("\n")).toEqual([]);
});
