import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///rzk/main.rzk";
const PROGRAM = `#lang rzk-1

#data nat := zero | suc (n : nat)

#define double (n : nat) : nat
  := rec-nat nat zero (\\ _ r → suc (suc r)) n

#compute-nf double (suc zero)
`;
const SHAPES = `#lang rzk-1

#define hom (A : U) (x y : A) : U
  := (t : 2) → A [t ≡ 0₂ ↦ x , t ≡ 1₂ ↦ y]

#define map (A B : U) (F : A → B) (x y : A) (f : hom A x y) : hom B (F x) (F y)
  := \\ t → ?image
`;

test.skip(!hasPackage("rzk"), "the Rzk package is not in the e2e directory (PLAYGROUND_PACKAGES)");

// Rzk checks and runs no program, so no step prints more than a message holds.
test("Rzk checks a file, shows a hole's goal and a diagram, answers hover and completion, and marks an error", async ({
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
  await page.evaluate(() => window.harness.load("rzk"));

  await page.evaluate(({ uri, text }) => window.harness.editor("rzk", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-rzk");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword").first()).toBeAttached();

  // Run: what the file computes, and that all of it checks.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Everything is ok!/, { timeout: 90_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    streamed: { data: { text: string } }[];
  };
  expect(ran.status).toBe("ok");
  expect(ran.streamed.map((i) => i.data.text).join("")).toBe(
    "Computing NF for double (suc zero)\n  suc (suc zero)\n",
  );

  // A hole's goal with its context, and the diagrams, each an output of its own.
  const parts = await page.evaluate(async (text) => {
    const uri = "playground:///rzk/shapes.rzk";
    window.harness.open("rzk", uri, text);
    const goals = await window.harness.run("rzk", uri, "goals", { line: 6, character: 13 });
    const diagrams = await window.harness.run("rzk", uri, "diagrams");
    return { goals: goals.result.items, diagrams: diagrams.streamed };
  }, SHAPES);
  expect(parts.goals).toMatchObject([
    {
      kind: "application/vnd.playground.goals+json",
      data: {
        goals: [
          {
            name: "?image",
            hypotheses: expect.arrayContaining([{ names: ["f"], type: { text: "hom A x y" } }]),
            conclusion: { text: "B [t ≡ 0₂ ↦ F x, t ≡ 1₂ ↦ F y]" },
          },
        ],
      },
    },
  ]);
  expect(parts.diagrams.map((i) => i.kind)).toContain("image/svg+xml");
  // The browser draws the diagram as an image of its own.
  const size = await page.evaluate(
    async (svg) => {
      const drawn = new Image();
      drawn.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      await drawn.decode();
      return [drawn.naturalWidth, drawn.naturalHeight];
    },
    parts.diagrams.find((i) => i.kind === "image/svg+xml")?.data as string,
  );
  expect(size).toEqual([224, 240]);

  // Hover: a definition with its type, from Rzk's language server.
  const hover = await page.evaluate((uri) => window.harness.hover("rzk", uri, 4, 10), URI);
  expect(JSON.stringify(hover)).toContain("(n : nat)");

  // Completion: a definition of the file.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("#compute dou");
  const options = page.locator(".cm-tooltip-autocomplete");
  await expect(options).toContainText("double", { timeout: 30_000 });
  await page.keyboard.press("Escape");

  // A type error, without a run: Rzk's own, at the term it names.
  await page.keyboard.type("ble nat\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toHaveText("double", {
    timeout: 30_000,
  });

  expect(violations, violations.join("\n")).toEqual([]);
});
