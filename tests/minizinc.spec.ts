import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///minizinc/main.mzn";
const MODEL = [
  "% Which things go into the bag?",
  "enum Item = { Tent, Stove, Lamp };",
  "array[Item] of int: weight = [28, 14, 5];",
  "array[Item] of int: value = [60, 35, 12];",
  "int: capacity = 40;",
  "array[Item] of var bool: packed;",
  "constraint sum(i in Item)(weight[i] * packed[i]) <= capacity;",
  "var int: worth = sum(i in Item)(value[i] * packed[i]);",
  "solve maximize worth;",
  "",
].join("\n");

/** Output of 17 Mi characters. */
const LONG_MODEL = `function string: long(int: n) =
  if n = 0 then "x" else let { string: half = long(n - 1) } in half ++ half endif;
output [long(24), long(20)];
`;

/** More pigeons than holes, without the constraint that would see it at once. */
const PIGEONS = `array[1..13] of var 1..12: hole;
constraint forall(i, j in 1..13 where i < j)(hole[i] != hole[j]);
`;

test.skip(
  !hasPackage("minizinc"),
  "the minizinc package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("MiniZinc optimizes, shows its solutions and a type error, stops an endless search, answers hover and completion", async ({
  page,
}) => {
  test.setTimeout(240_000);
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
  await page.evaluate(() => window.harness.load("minizinc"));

  await page.evaluate(({ uri, text }) => window.harness.editor("minizinc", uri, text), {
    uri: URI,
    text: MODEL,
  });
  const editor = page.locator("#editor-minizinc");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  // Run: the text of the command.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /==========/, { timeout: 90_000 });

  // The other outputs, each alone.
  const parts = await page.evaluate(async (text) => {
    const uri = "playground:///minizinc/parts.mzn";
    window.harness.open("minizinc", uri, text);
    const shown: Record<string, unknown[]> = {};
    for (const output of ["solution", "optimization", "flatzinc"]) {
      const { streamed } = await window.harness.run("minizinc", uri, output);
      // A later table takes the place of an earlier one.
      shown[output] = streamed.filter(
        ({ id }, i) => !id || !streamed.slice(i + 1).some((other) => other.id === id),
      );
    }
    return shown;
  }, MODEL);
  expect(parts["solution"]).toMatchObject([
    { data: { columns: ["Solution", "packed"] } },
    { data: "The last solution is optimal.\n" },
    { data: "packed:\n" },
    {
      data: {
        columns: ["Index", "Value"],
        rows: [
          ["Tent", "true"],
          ["Stove", "false"],
          ["Lamp", "true"],
        ],
      },
    },
  ]);
  expect(JSON.stringify(parts["optimization"])).toContain(
    "The last objective is proven to be the best.",
  );
  expect(parts["flatzinc"]).toMatchObject([
    { data: { language: "minizinc", text: expect.stringContaining("maximize worth;") } },
  ]);

  // An endless search ends with its worker when the document runs again.
  const stopped = await page.evaluate(async (pigeons) => {
    const uri = "playground:///minizinc/endless.mzn";
    window.harness.open("minizinc", uri, pigeons);
    const first = window.harness.run("minizinc", uri);
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const began = performance.now();
    window.harness.open("minizinc", uri, "var 7..7: done;\n");
    const { streamed } = await window.harness.run("minizinc", uri);
    await first.catch(() => {});
    return {
      text: streamed.map((i) => (i.data as { text?: string }).text ?? "").join(""),
      ms: performance.now() - began,
    };
  }, PIGEONS);
  expect(stopped.text).toBe("done = 7;\n----------\n");
  expect(stopped.ms).toBeLessThan(30_000);

  await expectLongPrint(page, "minizinc", "playground:///minizinc/long.mzn", LONG_MODEL);

  // Hover: a name of the model, and one of the standard library.
  const own = await page.evaluate((uri) => window.harness.hover("minizinc", uri, 6, 54), URI);
  expect(JSON.stringify(own)).toContain("int: capacity");
  const library = await page.evaluate((uri) => window.harness.hover("minizinc", uri, 6, 12), URI);
  expect(JSON.stringify(library)).toContain("sum");

  // Completion: a constraint of the library, then a name of the model.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("constraint cumul");
  const options = page.locator(".cm-tooltip-autocomplete");
  await expect(options).toContainText("cumulative", { timeout: 30_000 });
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+Backspace");
  await page.keyboard.type("capac");
  await expect(options).toContainText("capacity", { timeout: 30_000 });
  await page.keyboard.press("Escape");

  // A type error: MiniZinc's own, at its place, without a run.
  await page.keyboard.type('ity = "forty";\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeVisible({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
