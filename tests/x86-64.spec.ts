import type { Page } from "@playwright/test";
import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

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

/** The page with the package loaded and `text` in its editor. */
async function start(page: Page, id: string, uri: string, text: string) {
  await openHarness(page);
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
  return { editor, items };
}

test("x86-64 assembly runs, also while another program computes, and is checked as it is typed", async ({
  page,
}) => {
  test.skip(!hasPackage("x86-64"), "the package is not in the e2e directory (PLAYGROUND_PACKAGES)");
  test.setTimeout(240_000);
  const uri = "playground:///x86-64/main.asm";
  const { editor, items } = await start(page, "x86-64", uri, NASM);
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect.poll(() => editor.getAttribute("data-ran"), { timeout: 60_000 }).toContain("hello");

  // Another program of the page runs while one computes without end, on a machine of its own.
  const ENDLESS = "global _start\n_start: mov r12d, 5\nloop: jmp loop\n";
  items("run", ENDLESS, "endless").catch(() => {});
  expect(await items("run", NASM)).toMatch(/^ok .*hello/);

  // What is no instruction is an error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("section .text\nvfmadd23 1");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});

test("x86-64 assembly in the GNU syntax: `main`, and an error as it is typed", async ({ page }) => {
  test.skip(
    !hasPackage("x86-64-gas"),
    "the package is not in the e2e directory (PLAYGROUND_PACKAGES)",
  );
  test.setTimeout(120_000);
  const uri = "playground:///x86-64-gas/main.s";
  const { editor, items } = await start(page, "x86-64-gas", uri, GNU);
  expect(await items("run", GNU)).toMatch(/^error .*The program ended with exit status 42\./);
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("        movx $1, %eax");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});
