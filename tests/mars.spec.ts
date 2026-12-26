import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

/** One spec for both packages of languages/mars: their workers differ only in the dialect. */
const LANGUAGES = [
  {
    id: "riscv",
    name: "RISC-V assembly",
    program: `        .data
answer: .space 4
real:   .double 0
        .text
        li t0, 6
        li t1, 7
        mul a0, t0, t1
        sw a0, answer, t2
        li a7, 1                # PrintInt
        ecall
        fcvt.d.w ft0, a0
        fsd ft0, real, t2
        li a7, 10
        ecall
`,
    endless: "li s0, 5\nloop: addi t0, t0, 1\nj loop\n",
    short: "li a0, 7\nli a7, 1\necall\nli a7, 10\necall\n",
  },
  {
    id: "mips",
    name: "MIPS assembly",
    program: `        .data
answer: .space 4
real:   .double 0
        .text
        li $t0, 6
        li $t1, 7
        mul $a0, $t0, $t1
        sw $a0, answer
        li $v0, 1               # PrintInt
        syscall
        mtc1 $a0, $f0
        cvt.d.w $f0, $f0
        s.d $f0, real
        li $v0, 10
        syscall
`,
    endless: "li $s0, 5\nloop: addiu $t0, $t0, 1\nj loop\n",
    short: "li $a0, 7\nli $v0, 1\nsyscall\nli $v0, 10\nsyscall\n",
  },
];

for (const { id, name, program, endless, short } of LANGUAGES)
  test.describe(name, () => {
    test.skip(
      !hasPackage(id),
      `the ${id} package is not in the e2e directory (PLAYGROUND_PACKAGES)`,
    );

    test("runs, runs another while one computes, and is checked as it is typed", async ({
      page,
    }) => {
      test.setTimeout(180_000);
      const uri = `playground:///${id}/main.s`;
      await openHarness(page);
      await page.evaluate((id) => window.harness.load(id), id);
      await page.evaluate(({ id, uri, text }) => window.harness.editor(id, uri, text), {
        id,
        uri,
        text: program,
      });
      const editor = page.locator(`#editor-${id}`);
      await expect(editor.locator(".pg-t-keyword").first()).toBeAttached();
      await editor.locator(".cm-content").click();
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect.poll(() => editor.getAttribute("data-ran"), { timeout: 60_000 }).toContain("42");

      const run = async (name: string, text: string) => {
        const uri = `playground:///${id}/${name}.s`;
        return page.evaluate(
          async ({ id, uri, text }) => {
            window.harness.open(id, uri, text);
            const { streamed, result } = await window.harness.run(id, uri);
            return `${result.status} ${JSON.stringify([...streamed, ...(result.items ?? [])])}`;
          },
          { id, uri, text },
        );
      };

      // The worker answers while a program computes. `check.ts` waits for that one's end.
      const ended = run("endless", endless).catch(() => {});
      expect(await run("short", short)).toMatch(/^ok .*"7"/);
      expect(await Promise.race([ended, "runs on"])).toBe("runs on");

      // What is no instruction is an error under the text.
      await page.keyboard.press("ControlOrMeta+End");
      await page.keyboard.type("nothing");
      await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
    });
  });
