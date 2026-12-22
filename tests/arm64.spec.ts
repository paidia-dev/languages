import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///arm64/main.s";
const PROGRAM = `        mov x1, #6
        mov x2, #7
        mul x0, x1, x2
        adr x3, answer
        str x0, [x3]
        mov x4, #'!'
        msr console, x4
        hlt #0
        .bss
answer: .space 8
`;
const LINUX = `        .global _start
_start: mov x0, #1
        adr x1, hi
        mov x2, #4
        mov x8, #64
        svc #0
        mov x0, #2
        svc #0
        mov x0, #3
        mov x8, #93
        svc #0
hi:     .ascii "hi!\\n"
`;
const LONG_PROGRAM = `        ldr x1, count
        mov x0, #'x'
next:
${"        msr console, x0\n".repeat(64)}        subs x1, x1, #1
        b.ne next
        hlt #0
        .data
count:  .quad ${LONG / 64}
`;

test.skip(
  !hasPackage("arm64"),
  "the arm64 package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("ARM assembly runs, shows its registers, calls Linux, stops at a fault and is checked as it is typed", async ({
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
  await page.evaluate(() => window.harness.load("arm64"));
  await page.evaluate(({ uri, text }) => window.harness.editor("arm64", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-arm64");
  await expect(editor.locator(".pg-t-keyword").first()).toBeAttached();
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect.poll(() => editor.getAttribute("data-ran"), { timeout: 60_000 }).toContain("!");

  /** The items of an output of `text`, as JSON. */
  const items = (output: string, text: string) =>
    page.evaluate(
      async ({ output, text }) => {
        const uri = "playground:///arm64/other.s";
        window.harness.open("arm64", uri, text);
        const { streamed, result } = await window.harness.run("arm64", uri, output);
        return `${result.status} ${JSON.stringify([...streamed, ...(result.items ?? [])])}`;
      },
      { output, text },
    );
  expect(await items("registers", PROGRAM)).toContain('["x0","0x2a",42]');
  expect(await items("memory", PROGRAM)).toContain('"answer","0x000000000000002a",42]');
  expect(await items("listing", PROGRAM)).toContain("00000008  9b027c20  mul x0, x1, x2");
  expect(await items("run", "nop\nldur x0, [x0, #-8]\n")).toContain(
    "line 2: a negative address is outside the program's memory",
  );

  // Linux's `write` to both streams, and `exit`.
  expect(await items("run", LINUX)).toMatch(
    /^error .*"stdout","text":"hi!\\n".*"stderr","text":"hi!\\n".*The program exited with code 3\./,
  );

  // An endless loop ends by the package's own limit, with its registers.
  const ENDLESS = "mov x5, #5\nloop: b next\nnext: b loop\n";
  expect(await items("run", ENDLESS)).toMatch(/^error .*The program did not end: stopped after/);
  expect(await items("registers", ENDLESS)).toMatch(/^error .*\["x5","0x5",5\]/);

  await expectLongPrint(page, "arm64", "playground:///arm64/long.s", LONG_PROGRAM);

  const hover = await page.evaluate((uri) => window.harness.hover("arm64", uri, 2, 9), URI);
  expect(JSON.stringify(hover)).toContain("the low 64 bits");

  // Completion of an instruction; then what is no instruction is an error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(".text\nldrs");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("ldrsw", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
