import { expect, type Page, test } from "@playwright/test";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///r/main.R";
const PROGRAM = [
  "scores <- data.frame(name = c('Ada', 'Grace'), points = c(91, 85))",
  "scores",
  "half <- function(n) n / 2",
  "sapply(scores$points, half)",
  "median(scores$points)",
  "",
].join("\n");

test.skip(!hasPackage("r"), "the R package is not in the e2e directory (PLAYGROUND_PACKAGES)");

/** Opens the harness, and collects what the page's policy refuses. */
async function open(page: Page) {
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
  return violations;
}

/** Runs a program; what it printed, and how many pictures it drew. */
function run(page: Page, id: string, name: string, program: string) {
  return page.evaluate(
    async ({ id, uri, program }) => {
      window.harness.open(id, uri, program);
      const { streamed, result } = await window.harness.run(id, uri);
      const items = [...streamed, ...(result.items ?? [])];
      return {
        status: result.status,
        text: items.map(({ data }) => (data as { text?: string } | null)?.text ?? "").join(""),
        // A page is empty where it begins, and replaced once it is drawn.
        plots: items.flatMap(({ kind, data, op }) =>
          kind === "image/svg+xml" && op === "replace" ? [String(data)] : [],
        ),
        diagnostics: items.flatMap(({ kind, data }) =>
          kind?.endsWith("diagnostics+json") ? (data as { message: string }[]) : [],
        ),
      };
    },
    { id, uri: `playground:///${id}/${name}.R`, program },
  );
}

test("R runs a program and draws, answers hover and completion, and shows errors", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const violations = await open(page);
  await page.evaluate(() => window.harness.load("r"));
  await page.evaluate(({ uri, text }) => window.harness.editor("r", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-r");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: values print as R prints them.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /88/, { timeout: 180_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    streamed: { data: { text: string } }[];
  };
  expect(ran.status).toBe("ok");
  expect(ran.streamed.map((i) => i.data.text).join("")).toBe(
    "   name points\n1   Ada     91\n2 Grace     85\n[1] 45.5 42.5\n[1] 88\n",
  );

  // A page of a plot is an SVG of its own, with letters drawn from the package's fonts.
  const drawn = await run(page, "r", "plot", "plot(1:3, main = 'Three')\nhist(c(1, 2, 2))\n");
  expect(drawn.status).toBe("ok");
  expect(drawn.plots).toHaveLength(2);
  expect(drawn.plots[0]).toMatch(/<g id="glyph-0-0">|<symbol/);

  // An error: what was printed before it, R's words, a diagnostic at its line. Then a new R.
  const boom = await run(page, "r", "boom", "x <- 1\nprint('before')\nlog(-1)\nstop('no')\nx\n");
  expect(boom.status).toBe("error");
  expect(boom.text).toBe(
    '[1] "before"\n[1] NaN\nWarning message:\nIn log(-1) : NaNs produced\nError: no\nExecution halted\n',
  );
  expect(boom.diagnostics.map((d) => d.message)).toEqual(["NaNs produced", "Error: no"]);
  expect((await run(page, "r", "after", "exists('x')\n")).text).toBe("[1] FALSE\n");

  // Calls through C nest as deep as natively in every browser, in several of its stacks. A recursion without
  // end is R's own error, which a program can catch.
  const deep = await run(
    page,
    "r",
    "deep",
    [
      "count <- function(n) if (n == 0) 0 else 1 + sapply(n - 1, count)",
      "count(1000)",
      "f <- function(n) sapply(1, function(i) f(n + 1))",
      "tryCatch(f(1), error = function(e) cat('caught\\n'))",
      "g <- function(n) g(n + 1)",
      "g(1)",
      "",
    ].join("\n"),
  );
  expect(deep.status).toBe("error");
  expect(deep.text).toMatch(/^\[1\] 1000\ncaught\nError: evaluation nested too deeply/);

  await expectLongPrint(page, "r", "playground:///r/long.R", `cat(strrep("x", ${LONG}), "\\n")\n`);

  // Hover: `median` in R's help.
  const hover = await page.evaluate((uri) => window.harness.hover("r", uri, 4, 2), URI);
  expect(JSON.stringify(hover)).toContain("Compute the sample median");

  // Completion: R's own functions.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("quanti");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("quantile", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.insertText("le(1:3)\na b\n");

  // A syntax error: R's own message, under the text.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});

test("R with packages: ggplot2 and dplyr, one of the site's own, and one it asks for late", async ({
  page,
}) => {
  test.skip(!hasPackage("r-packages"), "no r-packages in the e2e directory");
  test.setTimeout(300_000);
  const violations = await open(page);
  await page.evaluate(async () => {
    await window.harness.load("r-packages");
    await window.harness.activate("r-packages");
  });

  const tidy = await run(
    page,
    "r-packages",
    "tidy",
    [
      "library(dplyr, warn.conflicts = FALSE)",
      "library(ggplot2)",
      "means <- mtcars |> group_by(cyl) |> summarise(mpg = mean(mpg))",
      "means$mpg",
      "ggplot(means, aes(factor(cyl), mpg)) + geom_col()",
      "greetings::greet('Ada')",
      "",
    ].join("\n"),
  );
  expect(tidy.text).toBe('[1] 26.66364 19.74286 15.10000\n[1] "Hello, Ada!"\n');
  expect(tidy.status).toBe("ok");
  expect(tidy.plots).toHaveLength(1);

  // A name that no scan of the text finds: R asks for the package, and the program starts again.
  const late = await run(
    page,
    "r-packages",
    "late",
    "cat('once\\n')\nlibrary(paste0('MA', 'SS'), character.only = TRUE)\nfractions(0.75)\n",
  );
  expect(late.status).toBe("ok");
  expect(late.text).toContain("[1] 3/4");

  expect(violations, violations.join("\n")).toEqual([]);
});
