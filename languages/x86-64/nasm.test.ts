import { expect, test } from "vitest";
import { sizeless } from "./nasm.ts";

test("a statement whose place in memory has no size", () => {
  const own = (name: string) => name === "value";
  for (const line of [
    "mov [rax], 5",
    "a: inc [count]",
    "lock add [rdi+4*rax], LIMIT",
    "shl [rax], cl",
    "test [rax], 'a'",
    "fld [half]",
    "cvtsi2sd xmm0, [rax]",
    "mul [ecx]",
  ])
    expect(sizeless(line, own), line).toBe(true);
  for (const line of [
    "mov byte [rax], 5",
    "mov [rax], dword 5",
    "mov [rax], ecx",
    "mov [rsp], cl",
    "mov r8b, [rax]",
    "mov [rax], value",
    "mov [rax], %1",
    "mov eax, 5",
    "movzx eax, byte [rax]",
    "movaps xmm0, [rax]",
    "push [rax]",
    "lea rax, [rbx]",
    "add st0, st1",
    "mov: db 1",
  ])
    expect(sizeless(line, own), line).toBe(false);
});
