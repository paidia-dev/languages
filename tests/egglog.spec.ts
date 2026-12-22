import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///egglog/main.egg";
const PROGRAM = [
  "; Addition commutes.",
  "(datatype Math (Num i64) (Add Math Math))",
  "(rewrite (Add a b) (Add b a))",
  "(let $sum (Add (Num 1) (Num 2)))",
  "(run 2)",
  "(extract $sum 2)",
  "(check (= $sum (Add (Num 2) (Num 1))))",
  "",
].join("\n");

test.skip(
  !hasPackage("egglog"),
  "the egglog package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("egglog runs a program, draws its e-graph, completes and shows an error", async ({ page }) => {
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
  await page.evaluate(() => window.harness.load("egglog"));

  await page.evaluate(({ uri, text }) => window.harness.editor("egglog", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-egglog");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  const run = (name: string, text: string, output?: string) =>
    page.evaluate(
      async ({ uri, text, output }) => {
        window.harness.open("egglog", uri, text);
        const { streamed, result } = await window.harness.run("egglog", uri, output);
        const items = [...streamed, ...(result.items ?? [])];
        const data = (kind: string) =>
          items.filter((i) => i.kind.includes(kind)).map((i) => i.data);
        return {
          status: result.status,
          text: (data("x-ansi") as { text: string }[]).map((d) => d.text).join(""),
          verdicts: data("verdicts").flat(),
          graph: data("graph") as { nodes: { label: string }[] }[],
        };
      },
      { uri: `playground:///egglog/${name}.egg`, text, output },
    );

  const ran = await run("ran", PROGRAM);
  expect(ran.status).toBe("ok");
  expect(ran.text).toBe("(\n   (Add (Num 1) (Num 2))\n   (Add (Num 2) (Num 1))\n)\n");
  expect(ran.verdicts).toEqual([{ name: "(check (= $sum (Add (Num 2) (Num 1))))", ok: true }]);

  // The e-graph: both sums in the class of `$sum`.
  const drawn = await run("ran", PROGRAM, "graph");
  expect(drawn.graph[0]?.nodes.map((n) => n.label).sort()).toEqual([
    "Add",
    "Add",
    "Math",
    "Math",
    "Math $sum",
    "Num 1",
    "Num 2",
  ]);

  // A term nested deeper than any program's: the browser's stack holds it, or the run says so.
  const deep = `(datatype N (Z) (S N))\n(extract ${"(S ".repeat(500)}(Z)${")".repeat(500)})\n`;
  expect((await run("deep", deep)).text.length).toBe(500 * 4 + 4);

  await expectLongPrint(
    page,
    "egglog",
    "playground:///egglog/long.egg",
    // Doubled 20 times, since a document cannot be as long as the print.
    `(let $s0 "${"x".repeat(LONG / 2 ** 20)}")\n${Array.from({ length: 20 }, (_, i) => `(let $s${i + 1} (+ $s${i} $s${i}))\n`).join("")}(extract $s20)\n`,
  );

  // Hover: a constructor's type, and egglog's own documentation of a command.
  const hover = (line: number, character: number) =>
    page
      .evaluate(
        ({ uri, line, character }) => window.harness.hover("egglog", uri, line, character),
        { uri: URI, line, character },
      )
      .then((h) => JSON.stringify(h));
  expect(await hover(2, 11)).toContain("(Add Math Math) -> Math");
  expect(await hover(5, 3)).toContain("smallest representative");

  // Completion: the document's own global.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("(extract $s");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("$sum", {
    timeout: 30_000,
  });
  // CodeMirror takes no key for a popup younger than 75 ms.
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await expect(editor.locator(".cm-content")).toContainText("(extract $sum");

  // An error as you type, from egglog's type checker.
  await page.keyboard.insertText("\n(Nun 1)\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
