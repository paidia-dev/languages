import { expect, type Page, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const EXIT = "        mov eax, 60\n        xor edi, edi\n        syscall\n";
const NASM = `        global _start
_start: mov eax, 1
        mov edi, 1
        mov esi, text
        mov edx, 6
        syscall
        mov ebx, 6
        imul rbx, rbx, -7
        mov [answer], rbx
${EXIT}        section .rodata
text:   db "hello", 10
        section .bss
answer: resq 1
`;
const GNU = `        .globl main
main:   pushq %rbx
        movl $6, %ebx
        imulq $7, %rbx, %rax
        popq %rbx
        ret
`;
const BLOCK = 1 << 16;
const LONG_PROGRAM = `        global _start
_start: mov edi, block
        mov ecx, ${BLOCK}
        mov al, 'x'
        rep stosb
        mov ebx, ${LONG / BLOCK}
.next:  mov eax, 1
        mov edi, 1
        mov esi, block
        mov edx, ${BLOCK}
        syscall
        dec ebx
        jnz .next
${EXIT}        section .bss
block:  resb ${BLOCK}
`;

/** The page with the package loaded and `text` in its editor; what the policy refused. */
async function start(page: Page, id: string, uri: string, text: string) {
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const said = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(said) &&
      !/Ignoring .x-frame-options./i.test(said)
    )
      violations.push(said);
  });
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate((id) => window.harness.load(id), id);
  await page.evaluate(({ id, uri, text }) => window.harness.editor(id, uri, text), {
    id,
    uri,
    text,
  });
  const editor = page.locator(`#editor-${id}`);
  await expect(editor.locator(".pg-t-keyword").first()).toBeAttached();
  /** The items of an output of `text`, as JSON. */
  const items = (output: string, text: string, name = "other") =>
    page.evaluate(
      async ({ id, output, text, name }) => {
        const uri = `playground:///${id}/${name}`;
        window.harness.open(id, uri, text);
        const { streamed, result } = await window.harness.run(id, uri, output);
        return `${result.status} ${JSON.stringify([...streamed, ...(result.items ?? [])])}`;
      },
      { id, output, text, name },
    );
  return { editor, items, violations };
}

test("x86-64 assembly runs, shows its registers, memory and bytes, stops at a fault, and is checked as it is typed", async ({
  page,
}) => {
  test.skip(!hasPackage("x86-64"), "the package is not in the e2e directory (PLAYGROUND_PACKAGES)");
  test.setTimeout(240_000);
  const uri = "playground:///x86-64/main.asm";
  const { editor, items, violations } = await start(page, "x86-64", uri, NASM);
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect.poll(() => editor.getAttribute("data-ran"), { timeout: 60_000 }).toContain("hello");

  expect(await items("registers", NASM)).toContain('["rbx","0xffffffffffffffd6",-42]');
  expect(await items("memory", NASM)).toContain('"answer","0xffffffffffffffd6",-42]');
  expect(await items("listing", NASM)).toContain("00401000  b8 01 00 00 00");
  expect(await items("run", `global _start\n_start: xor ebx, ebx\n div ebx\n${EXIT}`)).toMatch(
    /^error .*"stderr","text":"line 3: This division has no result/,
  );
  // An instruction that is not here is an error, and no other one.
  expect(await items("run", "global _start\n_start: aesenc xmm0, xmm1\n")).toMatch(
    /^error .*line 2: The processor here does not have this instruction/,
  );

  // An endless loop ends by the package's own limit, with its registers; another program of the
  // page runs meanwhile, on a machine of its own.
  const ENDLESS = "global _start\n_start: mov r12d, 5\nloop: jmp loop\n";
  const [endless, meanwhile] = await Promise.all([
    items("run", ENDLESS, "endless"),
    items("run", NASM),
  ]);
  expect(meanwhile).toMatch(/^ok .*hello/);
  expect(endless).toMatch(/^error .*The program did not end: stopped after/);
  expect(await items("registers", ENDLESS, "endless")).toMatch(/^error .*\["r12","0x5",5\]/);

  await expectLongPrint(page, "x86-64", "playground:///x86-64/long.asm", LONG_PROGRAM);

  const hover = await page.evaluate((uri) => window.harness.hover("x86-64", uri, 7, 10), uri);
  expect(JSON.stringify(hover)).toContain("with a sign, the low half");

  // Completion of an instruction; then what is no instruction is an error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("section .text\nvfmadd23");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("vfmadd231ps", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.insertText(" 1");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
  expect(violations, violations.join("\n")).toEqual([]);
});

test("x86-64 assembly in the GNU syntax: `main`, both orders of the operands, an error as it is typed", async ({
  page,
}) => {
  test.skip(
    !hasPackage("x86-64-gas"),
    "the package is not in the e2e directory (PLAYGROUND_PACKAGES)",
  );
  test.setTimeout(120_000);
  const uri = "playground:///x86-64-gas/main.s";
  const { editor, items, violations } = await start(page, "x86-64-gas", uri, GNU);
  expect(await items("run", GNU)).toMatch(/^error .*The program exited with status 42\./);
  expect(await items("listing", GNU)).toContain("48 6b c3 07     imulq $7, %rbx, %rax");
  expect(
    await items("run", ".intel_syntax noprefix\n.globl main\nmain: xor eax, eax\n div eax\n"),
  ).toMatch(/^error .*"stderr","text":"line 4: This division has no result/);

  const hover = await page.evaluate((uri) => window.harness.hover("x86-64-gas", uri, 3, 10), uri);
  expect(JSON.stringify(hover)).toContain("with a sign, the low half");
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("        movx $1, %eax");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
  expect(violations, violations.join("\n")).toEqual([]);
});
