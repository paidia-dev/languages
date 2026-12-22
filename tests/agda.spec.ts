import { FULL, hasPackage } from "./sites.ts";
import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";

const SITE = FULL;
const URI = "playground:///agda/Main.agda";
const PROGRAM = "module Main where\n\ndata N : Set where\n  z : N\n  s : N → N\n";

test.skip(
  !hasPackage("agda"),
  "the Agda package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Agda checks a module, shows a hole's goal with tags, answers hover, and shows a diagnostic", async ({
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
  const download = await page.evaluate(() => window.harness.load("agda"));
  expect(download).toMatchObject({ runtime: "wasm+wasm" });

  await page.evaluate(({ uri, text }) => window.harness.editor("agda", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-agda");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword").first()).toHaveText("module");

  // Run: checked by Agda, and its summary printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Checked Main: no goals/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // Goals after a check: a hole's type and context as the goals kind, each name a tag.
  const goals = await page.evaluate(async () => {
    const uri = "playground:///agda/Hole.agda";
    window.harness.open(
      "agda",
      uri,
      "module Hole where\n\ndata N : Set where\n  z : N\n  s : N → N\n\nf : N → N\nf n = ?\n",
    );
    const { result } = await window.harness.run("agda", uri, "goals", { line: 7, character: 6 });
    return result.items?.find((i) => i.kind === "application/vnd.playground.goals+json");
  });
  expect(goals?.id).toBe("goal-0");
  expect(goals?.data).toEqual({
    goals: [
      {
        hypotheses: [{ names: ["n"], type: { text: "N", tags: [{ id: "0:N", from: 0, to: 1 }] } }],
        conclusion: { text: "N", tags: [{ id: "1:N", from: 0, to: 1 }] },
      },
    ],
  });

  // Hover: the type of the constructor `s`.
  const hover = await page.evaluate((uri) => window.harness.hover("agda", uri, 4, 2), URI);
  expect(JSON.stringify(hover)).toContain("N → N");

  // An error: Agda's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\nbad : N\nbad = nothing\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
