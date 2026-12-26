import { expect, openHarness, test } from "./fixture.ts";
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

test("ClojureScript runs a program with input, and shows an error", async ({ page }) => {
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

  // An error in a promise that a form gives and nothing waits for ends the run, at its place.
  const lost = await run(
    "lost",
    '(defn ^:async later []\n  (await (js/Promise.resolve 1))\n  (throw (js/Error. "late")))\n(later)\nnil\n',
  );
  expect(lost.status).toBe("error");
  expect(lost.text).toMatch(/^main\.cljs:3:\d+: late\n/);

  // A name that nothing defines is the compiler's warning.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("(square nn)\n");
  await expect(editor.locator(".cm-lintRange-warning").first()).toBeAttached({ timeout: 30_000 });
});
