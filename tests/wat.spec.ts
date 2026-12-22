import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///wat/main.wat";
const PROGRAM = `(module
  (func $half (param $n i32) (result i32)
    (i32.div_u (local.get $n) (i32.const 2)))
  (func (export "main") (result i32)
    (call $half (i32.const 84))))
`;
/** A mebibyte of `x`, printed until `LONG` are out. */
const LONG_PROGRAM = `(module
  (import "console" "write" (func $write (param i32 i32)))
  (memory (export "memory") 16)
  (func (export "main") (local $left i32)
    (memory.fill (i32.const 0) (i32.const 0x78) (i32.const 0x100000))
    (local.set $left (i32.const ${LONG / (1024 * 1024)}))
    (loop $again
      (call $write (i32.const 0) (i32.const 0x100000))
      (br_if $again (local.tee $left (i32.sub (local.get $left) (i32.const 1)))))))
`;

test.skip(!hasPackage("wat"), "the wat package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("WebAssembly text runs, traps at its line, lists its binary and is checked as it is typed", async ({
  page,
  browserName,
}) => {
  test.setTimeout(120_000);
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
  await page.evaluate(() => window.harness.load("wat"));
  await page.evaluate(({ uri, text }) => window.harness.editor("wat", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-wat");
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect
    .poll(() => editor.getAttribute("data-ran"), { timeout: 60_000 })
    .toContain('["main()","i32","42"]');

  const run = (name: string, text: string, output?: string) =>
    page.evaluate(
      async ({ uri, text, output }) => {
        window.harness.open("wat", uri, text);
        const { streamed, result } = await window.harness.run("wat", uri, output);
        const items = [...streamed, ...(result.items ?? [])] as { kind: string; data: unknown }[];
        return {
          status: result.status,
          text: items.map((i) => (i.data as { text?: string }).text ?? "").join(""),
          lines: items
            .filter((i) => i.kind.includes("diagnostics"))
            .flatMap((i) => i.data as { range: { start: { line: number } } }[])
            .map((d) => d.range.start.line),
        };
      },
      { uri: `playground:///wat/${name}.wat`, text, output },
    );

  // A trap: the standard's name for it, and the function it was in. WebKit's stack
  // says no offset, so its diagnostic is the function's.
  const trap = await run("trap", PROGRAM.replace("(i32.const 2)", "(i32.const 0)"));
  expect(trap.status).toBe("error");
  expect(trap.text).toMatch(/^trap: integer divide by zero\n {2}in \$half(, line 3)?\n {2}in main/);
  expect(trap.lines).toEqual([trap.text.includes("line 3") ? 2 : 1]);

  // One `log` for each import, with its own types: the engine reads them in their order.
  const types = await run(
    "types",
    `(module
  (import "console" "log" (func $f32 (param f32)))
  (import "console" "log" (func $f64 (param f64)))
  (func (export "main")
    (call $f32 (f32.const 0.1))
    (call $f64 (f64.promote_f32 (f32.const 0.1)))))`,
  );
  expect(types.text).toBe("0.1\n0.10000000149011612\n");

  // Each engine's own words for the other traps. Playwright's headless Chromium lacks V8's
  // handler of memory faults, so that one trap ends its page; the check under Node.js has it.
  for (const [name, fields, body] of [
    ["unreachable", "", "(unreachable)"],
    ["integer overflow", "", "(drop (i32.div_s (i32.const 0x80000000) (i32.const -1)))"],
    [
      browserName === "firefox"
        ? "invalid conversion to integer"
        : "integer overflow or invalid conversion to integer",
      "",
      "(drop (i32.trunc_f64_s (f64.const nan)))",
    ],
    ...(browserName === "chromium"
      ? []
      : [["out of bounds memory access", "(memory 1)", "(drop (i32.load (i32.const 65536)))"]]),
    ["out of bounds table access", "(table 1 funcref)", "(drop (table.get 0 (i32.const 9)))"],
    ["undefined element", "(table 1 funcref)", "(call_indirect (i32.const 9))"],
    ["null function reference", "(type $t (func))", "(call_ref $t (ref.null $t))"],
    [
      "out of bounds array access",
      "(type $a (array i32))",
      "(drop (array.get $a (array.new_default $a (i32.const 1)) (i32.const 1)))",
    ],
    [
      "out of bounds memory access",
      '(type $a (array i32)) (data $d "abc")',
      "(drop (array.new_data $a $d (i32.const 1) (i32.const 1)))",
    ],
    [
      "cast failure",
      "(type $s (struct (field i32)))",
      "(drop (ref.cast (ref i31) (struct.new_default $s)))",
    ],
    ["call stack exhausted", "(func $f (call $f))", "(call $f)"],
  ]) {
    const { text } = await run("traps", `(module ${fields} (func (export "main") ${body}))`);
    expect.soft(text.split("\n")[0], `${name}: ${text}`).toBe(`trap: ${name}`);
  }

  await expectLongPrint(page, "wat", "playground:///wat/long.wat", LONG_PROGRAM);

  const listing = await run("main", PROGRAM, "binary");
  expect(listing.text).toContain("i32.div_u");

  // Hover: the type of `i32.div_u`.
  const hover = await page.evaluate((uri) => window.harness.hover("wat", uri, 2, 9), URI);
  expect(JSON.stringify(hover)).toContain("[i32 i32] -> [i32]");

  // Completion of an instruction, whose name holds a dot; then an error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("(func i32.clz");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("i32.clz", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
