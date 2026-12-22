import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///clingo/main.lp";
const PROGRAM = [
  "% A round trip through four towns.",
  "road(1,2,3; 2,3,1; 3,4,2; 4,1,2; 1,3,9; 3,2,1; 2,4,5; 4,3,2).",
  "{ go(X,Y) : road(X,Y,_) } = 1 :- X = 1..4.",
  "{ go(X,Y) : road(X,Y,_) } = 1 :- Y = 1..4.",
  "seen(Y) :- go(1,Y).",
  "seen(Y) :- seen(X), go(X,Y).",
  ":- X = 1..4, not seen(X).",
  "#minimize { C,X,Y : go(X,Y), road(X,Y,C) }.",
  "#show go/2.",
  "",
].join("\n");

/** One atom with 17 Mi characters. */
const LONG_PROGRAM = `#script (lua)
function long() return string.rep("x", 17 * 1024 * 1024) end
#end.
p(@long()).
`;

/** More pigeons than holes: no search ends in the time a reader waits. */
const PIGEONS = `pigeon(1..12). hole(1..11).
{ in(P,H) : hole(H) } = 1 :- pigeon(P).
:- in(P,H), in(Q,H), P < Q.
`;

test.skip(
  !hasPackage("clingo"),
  "the clingo package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("clingo optimises, shows its answer sets and an unsafe variable, stops an endless search, answers hover and completion", async ({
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
  await page.evaluate(() => window.harness.load("clingo"));

  await page.evaluate(({ uri, text }) => window.harness.editor("clingo", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-clingo");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  // Run: the text of the command.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /OPTIMUM FOUND/, { timeout: 90_000 });

  // The other outputs, each alone: the answer sets, the optimisation, the ground program.
  const parts = await page.evaluate(async (text) => {
    const uri = "playground:///clingo/parts.lp";
    window.harness.open("clingo", uri, text);
    const shown: Record<string, unknown[]> = {};
    for (const output of ["answers", "optimisation", "ground"]) {
      const { streamed } = await window.harness.run("clingo", uri, output);
      // A later table takes the place of an earlier one.
      shown[output] = streamed.filter(
        ({ id }, i) => !id || !streamed.slice(i + 1).some((other) => other.id === id),
      );
    }
    return shown;
  }, PROGRAM);
  // One table for the answer set, a column for each argument.
  const best = {
    columns: ["go 1", "go 2"],
    rows: [
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 1],
    ],
  };
  expect(parts["answers"]).toMatchObject([
    { data: { columns: ["Answer", "Cost", "go/2"] } },
    { data: "The last answer set is optimal.\n" },
    {},
    { data: best },
  ]);
  expect(JSON.stringify(parts["optimisation"])).toContain(
    "The last cost is proven to be the best.",
  );
  expect(parts["ground"]).toMatchObject([
    { data: { language: "clingo", text: expect.stringContaining(":~go(1,2).[3@0,1,2]\n") } },
  ]);

  // An endless search ends with its worker when the document runs again.
  const stopped = await page.evaluate(async (pigeons) => {
    const uri = "playground:///clingo/endless.lp";
    window.harness.open("clingo", uri, pigeons);
    const first = window.harness.run("clingo", uri);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const began = performance.now();
    window.harness.open("clingo", uri, "done.\n");
    const { streamed } = await window.harness.run("clingo", uri);
    await first.catch(() => {});
    return {
      text: streamed.map((i) => (i.data as { text?: string }).text ?? "").join(""),
      ms: performance.now() - began,
    };
  }, PIGEONS);
  expect(stopped.text).toContain("\ndone\nSATISFIABLE\n");
  expect(stopped.ms).toBeLessThan(30_000);

  await expectLongPrint(page, "clingo", "playground:///clingo/long.lp", LONG_PROGRAM);

  // Hover: a predicate of the program, and a directive.
  const predicate = await page.evaluate((uri) => window.harness.hover("clingo", uri, 4, 1), URI);
  expect(JSON.stringify(predicate)).toContain("seen/1");
  const directive = await page.evaluate((uri) => window.harness.hover("clingo", uri, 7, 4), URI);
  expect(JSON.stringify(directive)).toContain("#minimize");

  // Completion: a directive, then a predicate of the program.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("#ext");
  const options = page.locator(".cm-tooltip-autocomplete");
  await expect(options).toContainText("#external", { timeout: 30_000 });
  await page.keyboard.press("Escape");
  await page.keyboard.type("ernal chickens.\nbird :- chi");
  await expect(options).toContainText("chickens", { timeout: 30_000 });
  await page.keyboard.press("Escape");

  // An unsafe variable: clingo's own error, under the rule, without a run.
  await page.keyboard.type("ckens, not go(X,1).\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeVisible({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
