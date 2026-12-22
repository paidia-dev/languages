import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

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
    registers: ['["a0 (x10)","0x0000002a",42]', '["ft0 (f0)","0x4045000000000000",42,"double"]'],
    machineCode: "00400008  02628533  mul x10,x5,x6 ",
    input: "li a7, 5\necall\n",
    fault: "nop\nlw t0, (zero)\n",
    endless: "li s0, 5\nloop: addi t0, t0, 1\nj loop\n",
    kept: '["s0 (x8, fp)","0x00000005",5]',
    short: "li a0, 7\nli a7, 1\necall\nli a7, 10\necall\n",
    long: `.data
x: .space 4096
.text
la t0, x
li t1, 0x78787878
li t2, 1024
fill: sw t1, (t0)
addi t0, t0, 4
addi t2, t2, -1
bnez t2, fill
li s0, ${LONG / 4096}
again: li a0, 1
la a1, x
li a2, 4096
li a7, 64
ecall
addi s0, s0, -1
bnez s0, again
li a7, 10
ecall
`,
    /** Where a hover is asked, and what it says. */
    hover: { line: 6, character: 9, says: "lower half" },
    typed: "fmad",
    completed: "fmadd.d",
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
    registers: ['["$a0 ($4)","0x0000002a",42]', '["$f0","0x00000000",0,42]'],
    machineCode: "00400008  71092002  mul $4,$8,$9 ",
    input: "li $v0, 5\nsyscall\n",
    fault: "nop\nlw $t0, ($zero)\n",
    endless: "li $s0, 5\nloop: addiu $t0, $t0, 1\nj loop\n",
    kept: '["$s0 ($16)","0x00000005",5]',
    short: "li $a0, 7\nli $v0, 1\nsyscall\nli $v0, 10\nsyscall\n",
    long: `.data
x: .space 4096
.text
la $t0, x
li $t1, 0x78787878
li $t2, 1024
fill: sw $t1, ($t0)
addiu $t0, $t0, 4
addiu $t2, $t2, -1
bnez $t2, fill
li $s0, ${LONG / 4096}
again: li $a0, 1
la $a1, x
li $a2, 4096
li $v0, 15
syscall
addiu $s0, $s0, -1
bnez $s0, again
li $v0, 10
syscall
`,
    hover: { line: 6, character: 9, says: "lower 32 bits" },
    typed: "cvt",
    completed: "cvt.d.w",
  },
];

for (const { id, name, program, registers, ...of } of LANGUAGES)
  test.describe(name, () => {
    test.skip(
      !hasPackage(id),
      `the ${id} package is not in the e2e directory (PLAYGROUND_PACKAGES)`,
    );

    test("runs, shows its registers, reads, stops at a fault and is checked as it is typed", async ({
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
      const uri = `playground:///${id}/main.s`;
      await openPage(page, `${FULL}/`);
      await expect(page.locator("html[data-ready=true]")).toBeAttached();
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

      let opened = 0;
      const open = async (text: string) => {
        const uri = `playground:///${id}/other-${++opened}.s`;
        await page.evaluate(({ id, uri, text }) => window.harness.open(id, uri, text), {
          id,
          uri,
          text,
        });
        /** The items of an output, as JSON. */
        return (output: string) =>
          page.evaluate(
            async ({ id, uri, output }) => {
              const { streamed, result } = await window.harness.run(id, uri, output);
              return `${result.status} ${JSON.stringify([...streamed, ...(result.items ?? [])])}`;
            },
            { id, uri, output },
          );
      };
      const main = await open(program);
      for (const row of registers) expect(await main("registers")).toContain(row);
      const memory = await main("memory");
      expect(memory).toContain('["0x10010000","answer","0x0000002a",42]');
      expect(memory).toContain('"real","0x4045000000000000",42]');
      expect(await main("listing")).toContain(of.machineCode);

      // The harness gives no input.
      expect(await (await open(of.input))("run")).toContain("line 2: The input has ended");
      expect(await (await open(of.fault))("run")).toContain(
        "line 2: Nothing is at the address 0x00000000",
      );

      // The worker answers while a program computes, which then ends by the package's own limit.
      const endless = await open(of.endless);
      const ended = endless("run");
      expect(await (await open(of.short))("run")).toMatch(/^ok .*"7"/);
      expect(await Promise.race([ended, "runs on"])).toBe("runs on");
      expect(await ended).toMatch(/^error .*The program did not end: stopped after 20 seconds/);
      expect(await endless("registers")).toContain(of.kept);

      await expectLongPrint(page, id, `playground:///${id}/long.s`, of.long);

      const { line, character, says } = of.hover;
      const hover = await page.evaluate(
        ({ id, uri, line, character }) => window.harness.hover(id, uri, line, character),
        { id, uri, line, character },
      );
      expect(JSON.stringify(hover)).toContain(says);

      // Completion of an instruction; then what is no instruction is an error under the text.
      await page.keyboard.press("ControlOrMeta+End");
      await page.keyboard.type(of.typed);
      await expect(page.locator(".cm-tooltip-autocomplete")).toContainText(of.completed, {
        timeout: 30_000,
      });
      await page.keyboard.press("Escape");
      await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

      expect(violations, violations.join("\n")).toEqual([]);
    });
  });
