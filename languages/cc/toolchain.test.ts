import { expect, it } from "vitest";
import { commandLine, Toolchain } from "./toolchain.ts";

it("reads a command as clang's driver prints it", () => {
  expect(commandLine(' "/bin/clang" "-cc1" "-D" "A=\\"b c\\"" "\\$x\\\\" ""')).toEqual([
    "/bin/clang",
    "-cc1",
    "-D",
    'A="b c"',
    "$x\\",
    "",
  ]);
  expect(commandLine(' "" "-cc1"')).toEqual(["-cc1"]);
});

it("gives the files to one task after another, and skips one that was cancelled meanwhile", async () => {
  const toolchain = new Toolchain("c", {} as WebAssembly.Module, [], async () => new Uint8Array());
  const log: string[] = [];
  const task = (name: string) => async () => {
    log.push(`${name} starts`);
    await new Promise((resolve) => setTimeout(resolve));
    log.push(`${name} ends`);
  };
  const cancel = new AbortController();
  const tasks = [
    toolchain.exclusive(task("a")),
    toolchain.exclusive(task("b"), cancel.signal),
    toolchain.exclusive(task("c")),
  ];
  cancel.abort();
  const ended = await Promise.allSettled(tasks);
  expect(ended.map((e) => e.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  expect(log).toEqual(["a starts", "a ends", "c starts", "c ends"]);
});
