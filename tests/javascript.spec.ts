import { expect, openHarness, test } from "./fixture.ts";
import { FULL, hasPackage, NONE } from "./sites.ts";

const URI = "playground:///javascript/main.js";
const PROGRAM = [
  "const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
  "await sleep(5);",
  'const greeting = "Hello from JavaScript";',
  "console.log(greeting);",
  "",
].join("\n");

test.skip(
  !hasPackage("javascript"),
  "the JavaScript package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("JavaScript runs a program, prints an uncaught error, gives the tests' verdicts, and shows a syntax error", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("javascript"));

  await page.evaluate(({ uri, text }) => window.harness.editor("javascript", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-javascript");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: imported from a blob: URL, and printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from JavaScript/, { timeout: 60_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // An uncaught exception: its message, class, properties and calls, and a mark at its line. Each
  // browser writes a stack in its own way.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///javascript/boom.js";
    const text = [
      'console.table([{ name: "a" }]);',
      "class Wrong extends Error {",
      "  code = 5;",
      "}",
      'const boom = () => { throw new Wrong("boom", { cause: new Error("why") }); };',
      "await 0;",
      "boom();",
      "",
    ].join("\n");
    window.harness.open("javascript", uri, text);
    const { streamed, result } = await window.harness.run("javascript", uri);
    const items = [...streamed, ...(result.items ?? [])];
    const of = (kind: string) => items.filter((i) => i.kind.includes(kind)).map((i) => i.data);
    return {
      status: result.status,
      text: (of("ansi") as { text: string }[]).map((d) => d.text).join(""),
      tables: of("table"),
      marks: (of("diagnostics") as { range: { start: { line: number } }; message: string }[][])
        .flat()
        .map((d) => `${d.range.start.line + 1} ${d.message}`),
    };
  });
  expect(boom.status).toBe("error");
  expect(boom.text).toMatch(
    /^Uncaught Wrong \[Error\]: boom\n {4}at boom \(main\.js:5:\d+\)\n {4}at main\.js:7:\d+ \{\n {2}code: 5,\n {2}\[cause\]: Error: why\n/,
  );
  expect(boom.tables).toEqual([{ columns: ["(index)", "name"], rows: [[0, "a"]] }]);
  expect(boom.marks).toEqual(["5 Wrong [Error]: boom"]);

  // Two programs started at once wait for each other: each prints to its own run, and what it
  // printed before a wait is shown before it goes on.
  const both = await page.evaluate(() =>
    Promise.all(
      [
        ["a", 50],
        ["b", 200],
      ].map(async ([name, ms]) => {
        const uri = `playground:///javascript/${name}.js`;
        const wait = `await new Promise((done) => setTimeout(done, ${ms}));`;
        const print = (when: string) => `console.log("${name} ${when}");`;
        window.harness.open("javascript", uri, [print("first"), wait, print("last")].join("\n"));
        const { streamed } = await window.harness.run("javascript", uri);
        return streamed.map((item) => (item.data as { text: string }).text);
      }),
    ),
  );
  expect(both).toEqual([
    ["a first\n", "a last\n"],
    ["b first\n", "b last\n"],
  ]);

  // A syntax error: the service's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("let x = ;\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  // One print longer than a message holds (the framework's `MAX_MESSAGE_LENGTH`, 16 Mi characters)
  // comes whole, in several items. `long-print.check.ts` asks it of the other languages.
  const long = await page.evaluate(async () => {
    const uri = "playground:///javascript/long.js";
    window.harness.open("javascript", uri, 'console.log("x".repeat(17 * 1024 * 1024));\n');
    const { streamed, result } = await window.harness.run("javascript", uri);
    const texts = streamed.map((item) => (item.data as { text: string }).text);
    return {
      status: result.status,
      whole: texts.join("") === `${"x".repeat(17 * 1024 * 1024)}\n`,
      several: texts.length > 1,
    };
  });
  expect(long).toEqual({ status: "ok", whole: true, several: true });

  // The page's tests: an error's place is read from its stack, which each browser writes in its own way.
  const checked = await page.evaluate(
    async ({ code, tests }) => {
      const uri = "playground:///javascript/check.js";
      window.harness.open("javascript", uri, code);
      const ran = await window.harness.run("javascript", uri, "check", undefined, { tests });
      const last = (kind: string) =>
        [...ran.streamed, ...(ran.result.items ?? [])].findLast((i) => i.kind.includes(kind))?.data;
      const marks = last("diagnostics") as {
        range: { start: { line: number } };
        message: string;
      }[];
      return {
        status: ran.result.status,
        verdicts: (last("verdicts") as { name: string; ok: boolean }[]).map(
          ({ name, ok }) => `${ok ? "ok" : "FAIL"} ${name}`,
        ),
        places: marks.map(({ range, message }) => `${range.start.line + 1} ${message}`),
      };
    },
    {
      code: [
        'console.log("ok forged");',
        "const total = (xs) => {",
        '  if (!xs) throw new RangeError("no numbers");',
        "  return xs[0];",
        "};",
        "",
      ].join("\n"),
      tests: [
        'import { test } from "node:test";',
        'import assert from "node:assert/strict";',
        'test("one", () => assert.equal(total([1]), 1));',
        'test("two", () => assert.equal(total([1, 2]), 3));',
        'test("none", () => { total(); });',
        "",
      ].join("\n"),
    },
  );
  expect(checked).toEqual({
    status: "ok",
    verdicts: ["ok one", "FAIL two", "FAIL none"],
    places: ["3 RangeError: no numbers"],
  });
});

test("JavaScript programs start workers: their console is the run's, the run waits for them", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openHarness(page);
  await page.evaluate(async () => {
    await window.harness.load("javascript");
    await window.harness.activate("javascript");
  });
  const run = (text: string) =>
    page.evaluate(async (text) => {
      const uri = "playground:///javascript/workers.js";
      window.harness.open("javascript", uri, text);
      const started = performance.now();
      const { streamed, result } = await window.harness.run("javascript", uri);
      return {
        status: result.status,
        text: JSON.stringify(streamed),
        seconds: (performance.now() - started) / 1000,
      };
    }, text);

  // A worker that answers a message and is ended, one that closes itself.
  const ok = await run(
    [
      "const source = 'console.log(\"worker started\"); onmessage = (e) => postMessage(e.data * 2);';",
      "const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));",
      "const worker = new Worker(url);",
      "URL.revokeObjectURL(url);",
      "worker.onmessage = (event) => { console.log('doubled', event.data); worker.terminate(); };",
      "worker.postMessage(21);",
      "new Worker(URL.createObjectURL(new Blob(['setTimeout(() => { console.error(\"closing\"); close(); }, 50);'])));",
      "",
    ].join("\n"),
  );
  expect(ok.status).toBe("ok");
  expect(ok.text).toContain("worker started");
  expect(ok.text).toContain("doubled 42");
  expect(ok.text).toContain("closing");
  expect(ok.text).not.toContain("paidia:worker");
  expect(ok.seconds).toBeLessThan(10);

  // An exception a worker does not catch fails the run.
  const failed = await run(
    "new Worker(URL.createObjectURL(new Blob(['throw new Error(\"in worker\")'])));\n",
  );
  expect(failed.status).toBe("error");
  expect(failed.text).toContain("Uncaught Error: in worker");

  // A worker that never ends is ended with the run, which says so.
  const endless = await run(
    "new Worker(URL.createObjectURL(new Blob(['setInterval(() => {}, 1000);'])));\n",
  );
  expect(endless.status).toBe("ok");
  expect(endless.text).toContain("The run ended a worker still running after 15 s");
  expect(endless.seconds).toBeGreaterThan(14);

  // Module workers do not start in the frame's opaque origin: refused with a reason.
  const module = await run(
    "new Worker(URL.createObjectURL(new Blob(['1'])), { type: 'module' });\n",
  );
  expect(module.status).toBe("error");
  expect(module.text).toContain("classic workers only");
});

// Containment (the framework's escape table has no row for a program's workers): a worker the
// program starts, and one that worker starts, reach no network. `importScripts` of the site's
// own script failing shows the frame's policy is inherited; a blob script still loads.
const PROBE = `
const site = FULL;
const out = [];
const attempt = async (name, f) => {
  try { await f(); out.push(name + ": open"); } catch { out.push(name + ": blocked"); }
};
const nested = (source) => new Promise((ok, no) => {
  const w = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
  w.onmessage = (e) => { w.terminate(); e.data === "open" ? ok() : no(); };
  w.onerror = (e) => { e.preventDefault(); no(); };
});
(async () => {
  await attempt("fetch site", () => fetch(site + "/index.json").then((r) => r.text()));
  await attempt("fetch other", () => fetch("https://example.org/").then((r) => r.text()));
  await attempt("xhr", () => new Promise((ok, no) => { const x = new XMLHttpRequest(); x.onload = ok; x.onerror = no; x.open("GET", site + "/index.json"); x.send(); }));
  await attempt("websocket", () => new Promise((ok, no) => { const w = new WebSocket(site.replace("http", "ws")); w.onopen = ok; w.onerror = no; w.onclose = no; }));
  await attempt("eventsource", () => new Promise((ok, no) => { const s = new EventSource(site + "/index.json"); s.onopen = ok; s.onerror = () => { s.close(); no(); }; }));
  await attempt("importScripts site", () => importScripts(site + "/harness.js"));
  await attempt("nested fetch", () => nested("fetch(" + JSON.stringify(site + "/index.json") + ").then(() => postMessage('open'), () => postMessage('blocked'))"));
  await attempt("nested importScripts", () => nested("try { importScripts(" + JSON.stringify(site + "/harness.js") + "); postMessage('open'); } catch { postMessage('blocked'); }"));
  await attempt("importScripts blob", () => importScripts(URL.createObjectURL(new Blob(["1"], { type: "text/javascript" }))));
  console.log(out.join("\\n"));
  close();
})();
`;

for (const [headers, site] of [
  ["full headers", FULL],
  ["no headers", NONE],
] as const) {
  test(`A program's workers reach no network (${headers})`, async ({ page, policy }) => {
    test.setTimeout(120_000);
    policy.provokes(/connect-src/, /script-src-elem.*\/harness\.js/);
    await openHarness(page, site);
    const text = [
      `const source = ${JSON.stringify(PROBE.replace("FULL", JSON.stringify(site)))};`,
      "new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));",
      "",
    ].join("\n");
    const printed = await page.evaluate(async (text) => {
      await window.harness.load("javascript");
      await window.harness.activate("javascript");
      const uri = "playground:///javascript/network.js";
      window.harness.open("javascript", uri, text);
      const { streamed } = await window.harness.run("javascript", uri);
      return streamed.map((item) => (item.data as { text?: string }).text ?? "").join("");
    }, text);
    expect(printed.trim().split("\n")).toEqual([
      "fetch site: blocked",
      "fetch other: blocked",
      "xhr: blocked",
      "websocket: blocked",
      "eventsource: blocked",
      "importScripts site: blocked",
      "nested fetch: blocked",
      "nested importScripts: blocked",
      "importScripts blob: open",
    ]);
  });
}
