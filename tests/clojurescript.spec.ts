import { expectVerdicts } from "./check-tests.ts";
import { expect, openHarness, test } from "./fixture.ts";
import { expectLongPrint, LONG } from "./long-print.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///clojurescript/main.cljs";
const PROGRAM = [
  ";; Squares.",
  "(ns main (:require [clojure.string :as str]))",
  "(defn square",
  '  "The square of a number."',
  "  [n]",
  "  (* n n))",
  '(println (str/join ", " (map square [1 2 3])))',
  "{:sum (reduce + (map square (range 10)))}",
  "",
].join("\n");

test.skip(
  !hasPackage("clojurescript"),
  "the ClojureScript package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("ClojureScript runs a program with input, completes and shows an error", async ({ page }) => {
  test.setTimeout(180_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("clojurescript"));

  await page.evaluate(({ uri, text }) => window.harness.editor("clojurescript", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-clojurescript");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("clojurescript", uri, text);
        const { streamed, result } = await window.harness.run("clojurescript", uri);
        const items = [...streamed, ...(result.items ?? [])];
        return {
          status: result.status,
          text: items
            .filter((i) => i.kind === "text/x-ansi")
            .map((i) => (i.data as { text: string }).text)
            .join(""),
          values: items.filter((i) => i.kind === "text/plain").map((i) => i.data as string),
        };
      },
      { uri: `playground:///clojurescript/${name}.cljs`, text },
    );

  // What it prints, then the last form's value.
  expect(await run("ran", PROGRAM)).toEqual({
    status: "ok",
    text: "1, 4, 9\n",
    values: ["{:sum 285}\n"],
  });

  // An error with its place; and calls as deep as this browser's stack holds.
  const boom = await run("boom", '(println "before")\n(throw (ex-info "stop" {:a 1}))\n');
  expect(boom.status).toBe("error");
  expect(boom.text).toMatch(/^before\nmain\.cljs:2:\d+: stop\n\{:a 1\}/);
  const deep = await run(
    "deep",
    "(defn depth [n] (if (zero? n) 0 (inc (depth (dec n)))))\n(println (depth 2000))\n(depth 1000000)\n",
  );
  expect(deep.text).toMatch(/^2000\n/);
  expect(deep.status).toBe("error");
  expect(deep.text).toMatch(/call stack|recursion/i);

  // One whose data cannot be printed is told at once too.
  const mute = await run("mute", '(throw (ex-info "x" {:a (map #(throw (js/Error. "y")) [1])}))\n');
  expect(mute.status).toBe("error");
  expect(mute.text).toMatch(/^main\.cljs:1:\d+: x\nThe error's data cannot be printed\./);

  // An error in a promise that a form gives and nothing waits for ends the run, at its place;
  // `await` waits for what the last form gives.
  const lost = await run(
    "lost",
    '(defn ^:async later []\n  (await (js/Promise.resolve 1))\n  (throw (js/Error. "late")))\n(later)\nnil\n',
  );
  expect(lost.status).toBe("error");
  expect(lost.text).toMatch(/^main\.cljs:3:\d+: late\n/);
  const waited = await run(
    "waited",
    '(defn ^:async greet []\n  (println "a")\n  (await (js/Promise. #(js/setTimeout % 20)))\n  (println "b"))\n(.then (greet) #(println "c"))\n',
  );
  expect(waited.text).toBe("a\nb\nc\n");

  // Each run is a worker of its own: what one writes on JavaScript's types is not in the next.
  const shape = "(defprotocol Shape (area [_]))\n";
  const written = `${shape}(extend-type js/Date Shape (area [_] 7))\n(area (js/Date.))\n`;
  expect((await run("written", written)).values).toEqual(["7\n"]);
  const gone = await run("gone", `${shape}(area (js/Date.))\n`);
  expect(gone.text).toContain("No protocol method Shape.area");

  await expectVerdicts(page, "clojurescript", "playground:///clojurescript/check.cljs", {
    code: '(defn total [numbers]\n  (if (empty? numbers) (throw (ex-info "none" {})) (reduce * numbers)))\n',
    tests: [
      "(require '[cljs.test :refer [deftest is]])",
      "(deftest one (is (= 1 (total [1]))))",
      "(deftest two (is (= 3 (total [1 2]))))",
      "(deftest nothing (is (= 0 (total []))))",
      "",
    ].join("\n"),
    verdicts: ["ok one", "FAIL two: expected 3, got 2", "FAIL nothing: none"],
    places: ["2 none"],
  });

  await expectLongPrint(
    page,
    "clojurescript",
    "playground:///clojurescript/long.cljs",
    `(print (.repeat "x" ${LONG}))\n`,
  );

  // Hover: the document's own function, and ClojureScript's documentation.
  const hover = (line: number, character: number) =>
    page
      .evaluate(
        ({ uri, line, character }) => window.harness.hover("clojurescript", uri, line, character),
        { uri: URI, line, character },
      )
      .then((h) => JSON.stringify(h));
  expect(await hover(6, 31)).toContain("The square of a number.");
  expect(await hover(7, 8)).toContain("f should be a function of 2 arguments");

  // Completion: a function by its namespace's alias.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("(str/upp");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("str/upper-case", {
    timeout: 30_000,
  });
  // CodeMirror takes no key for a popup younger than 75 ms.
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await expect(editor.locator(".cm-content")).toContainText("(str/upper-case");

  // A name that nothing defines is the compiler's warning.
  await page.keyboard.insertText(' "a")\n(square nn)\n');
  await expect(editor.locator(".cm-lintRange-warning").first()).toBeAttached({ timeout: 30_000 });
});
