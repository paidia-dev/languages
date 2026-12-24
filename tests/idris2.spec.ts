import { openPage } from "@paidia/core/testing";
import { expect, type Page, test } from "@playwright/test";
import { expectLongPrint } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///idris2/Main.idr";
const PROGRAM = `module Main

import Data.Vect

append : Vect n a -> Vect m a -> Vect (n + m) a
append [] ys = ys
append (x :: xs) ys = ?rest

main : IO ()
main = printLn (the Int 9007199254740993 * 3)
`;

test.skip(
  !hasPackage("idris2"),
  "the Idris 2 package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

/** The policy's refusals the page reports. */
function violationsOf(page: Page): string[] {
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
  return violations;
}

/** Runs a text and gives its status and what it said: what it printed, and each placed message. */
const run = (page: Page, name: string, text: string) =>
  page.evaluate(
    async ({ uri, text }) => {
      window.harness.open("idris2", uri, text);
      const { streamed, result } = await window.harness.run("idris2", uri);
      const items = [...streamed, ...(result.items ?? [])];
      return {
        status: result.status,
        text: items
          .flatMap(({ data }) => data as { text?: string; message?: string })
          .map(({ text, message }) => text ?? message ?? "")
          .join(""),
      };
    },
    { uri: `playground:///idris2/${name}.idr`, text },
  );

test("Idris 2 checks, runs, shows a hole, answers hover and completion, and shows an error", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const violations = violationsOf(page);
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("idris2"));
  await page.evaluate(({ uri, text }) => window.harness.editor("idris2", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-idris2");
  await expect(editor.locator(".pg-t-keyword").first()).toHaveText("module");

  // Run: 64-bit integers are exact.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /27021597764222979/, { timeout: 120_000 });

  // The hole's goal and context, each name in them a tag.
  const goals = await page.evaluate(async (uri) => {
    const { result } = await window.harness.run("idris2", uri, "holes", { line: 6, character: 24 });
    return result.items?.find((i) => i.kind === "application/vnd.playground.goals+json");
  }, URI);
  expect(goals?.data).toMatchObject({
    goals: [
      {
        name: "?rest at line 7",
        conclusion: {
          text: "Vect (S (plus len m)) a",
          tags: [{ from: 0, to: 4 }, {}, {}, {}, {}, {}],
        },
      },
    ],
  });

  // Hover, once the editor's worker has started too.
  await expect
    .poll(
      async () =>
        JSON.stringify(
          await page.evaluate((uri) => window.harness.hover("idris2", uri, 9, 9), URI),
        ),
      { timeout: 120_000 },
    )
    .toContain("printLn : ");

  // A crash; and recursion without end, which fills the memory of its run alone.
  const main = (body: string) => `module Main\n\n${body}\n`;
  expect
    .soft(
      await run(
        page,
        "crash",
        main(
          'partial\nfirst : List a -> a\nfirst (x :: _) = x\nfirst [] = idris_crash "no"\n\npartial\nmain : IO ()\nmain = printLn (first (the (List Int) []))',
        ),
      ),
    )
    .toEqual({ status: "error", text: "ERROR: no\n" });
  const deep = await run(
    page,
    "deep",
    main(
      "count : Integer -> Integer\ncount n = 2 + count (n + 1)\n\nmain : IO ()\nmain = printLn (count 0)",
    ),
  );
  expect.soft(deep.status).toBe("error");
  expect.soft(deep.text).toContain("The program's memory is full");

  // A call a million deep.
  expect
    .soft(
      await run(
        page,
        "loop",
        main(
          "sum : Nat -> Int\nsum Z = 0\nsum (S k) = cast k + sum k\n\nmain : IO ()\nmain = printLn (sum 1000000)",
        ),
      ),
    )
    .toEqual({ status: "ok", text: "499999500000\n" });

  // A long module and loops over long lists.
  const functions = Array.from(
    { length: 80 },
    (_, i) =>
      `||| The function ${i}.\nf${i} : List Nat -> String -> Maybe (List Nat)\nf${i} xs text = case words text of\n  ["one", "two"] => Just (map (+ ${i}) xs)\n  [] => Nothing\n  _ => if length text > ${i} then Just xs else Nothing\n`,
  );
  expect
    .soft(
      await run(
        page,
        "long-module",
        `module Main\n\nimport Data.List\nimport Data.String\n\n${functions.join("\n")}\nmain : IO ()\nmain = do\n  printLn (f7 [1, 2] "one two")\n  for_ [1 .. 100000] $ \\n => when (mod n 50000 == 0) (printLn n)\n  printLn (foldr (+) 0 (sort (reverse [1 .. 100000])))\n`,
      ),
    )
    .toEqual({ status: "ok", text: "Just [8, 9]\n50000\n100000\n5000050000\n" });

  await expectLongPrint(
    page,
    "idris2",
    "playground:///idris2/long.idr",
    main(
      'double : Nat -> String -> String\ndouble Z s = s\ndouble (S k) s = double k (s ++ s)\n\nmain : IO ()\nmain = putStrLn (double 20 "xxxxxxxxxxxxxxxxx")',
    ),
  );

  // Completion of a library's name, then the error the unfinished line is.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\nother : IO ()\nother = ");
  await page.keyboard.type("putStrL");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("putStrLn", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});

test("two playgrounds share the worker: one runs while the other loops and is stopped", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const violations = violationsOf(page);
  // A page that defines the elements; its own playgrounds make way for these two.
  await openPage(page, `${SITE}/scope.html`);
  await page.evaluate(() => {
    const program = (body: string) => `<pre><code>${body}</code></pre>`;
    const main = document.querySelector("main") as HTMLElement;
    main.innerHTML = [
      '<paidia-playground id="endless" language="idris2" base="/">',
      program(
        'main : IO ()\nmain = putStrLn "started" >> forever\n  where\n    forever : IO ()\n    forever = forever',
      ),
      '</paidia-playground><paidia-playground id="other" language="idris2" base="/">',
      program('main : IO ()\nmain = putStrLn "the other"'),
      "</paidia-playground>",
    ].join("");
  });
  const endless = page.locator("#endless");
  const other = page.locator("#other");
  // Before the first start Run's name also says what it downloads.
  const press = (playground: typeof other, name: "Run" | "Stop") =>
    playground.getByRole("button", { name: name === "Run" ? /^Run(:|$)/ : /^Stop$/ }).click();

  await press(endless, "Run");
  // Not in the whole playground: the program's text has the word too.
  await expect(endless.locator(".pg-output")).toContainText("started", { timeout: 120_000 });
  await press(other, "Run");
  await expect(other.locator(".pg-output")).toContainText("the other", { timeout: 120_000 });
  await press(endless, "Stop");
  await expect(endless.getByRole("button", { name: "Run", exact: true })).toBeVisible();

  // Both still run, each with its own text.
  await press(other, "Run");
  await press(endless, "Run");
  await expect(other.locator(".pg-output")).toHaveText(/^\s*the other\s*$/, { timeout: 120_000 });
  await expect(endless.locator(".pg-output")).toContainText("started", { timeout: 120_000 });
  await expect(endless.locator(".pg-output")).not.toContainText("the other");
  await press(endless, "Stop");

  expect(violations, violations.join("\n")).toEqual([]);
});
