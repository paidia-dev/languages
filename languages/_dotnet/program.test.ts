import { expect, it, vi } from "vitest";
import type { Files, Options, Runtime } from "./runtime.ts";

type Write = (stream: "stdout" | "stderr", text: string) => void;
/** What the program calls of the page. */
interface Page {
  note(text: string): void;
  leaving(): void;
  over(code: number): void;
}
/** What the program does, in a stand-in for the runtime. */
let program: (page: Page, write: Write) => void;

vi.mock("./runtime.ts", () => ({
  startRuntime: async (_: Files, options: Options): Promise<Runtime> => {
    let page: Page;
    const write: Write = (stream, text) => {
      for (const byte of new TextEncoder().encode(text)) options[stream]?.(byte);
    };
    return {
      setModuleImports: (_, given) => {
        page = given as unknown as Page;
      },
      getAssemblyExports: async () => ({
        Playground: { Host: { Run: () => program(page, write) } },
      }),
      memory: () => 0,
      stop: () => undefined,
    };
  },
}));
const { runProgram } = await import("./program.ts");

const JOB = {
  files: { native: {} as WebAssembly.Module, assemblies: new Map() },
  symbols: new Uint8Array(),
  argv: [],
  input: "",
};

/** What a run says, and how it ends. */
async function ran(what: typeof program) {
  program = what;
  const said: unknown[] = [];
  const ended = await runProgram(JOB, (one) => said.push(one));
  return { said, ...ended };
}
const left = (status: number) => Object.assign(new Error(), { status });

const printed = (stream: string, text: string) => ({ printed: [{ stream, text }] });

it("shows each line as it comes, and standard output before a later error", async () => {
  const { said, code, errors } = await ran((page, write) => {
    write("stdout", "a\nb");
    write("stderr", "c\n");
    write("stdout", "é");
    page.note("a note\n");
  });
  expect(said).toEqual([
    printed("stdout", "a\n"),
    printed("stdout", "b"),
    printed("stderr", "c\n"),
    printed("stdout", "é"),
    { note: "a note\n" },
  ]);
  expect({ code, errors }).toEqual({ code: 0, errors: "c\n" });
});

it("ends with the program's exit code, and drops what comes after its end", async () => {
  const exit = await ran((page, write) => {
    page.leaving();
    write("stdout", "a");
    throw left(300);
  });
  expect(exit.said).toEqual([
    printed("stdout", "a"),
    { note: "The program ended with exit status 44.\n" },
  ]);
  const aborted = await ran((page, write) => {
    write("stderr", "why\n");
    page.over(134);
    write("stderr", "Unhandled Exception:\nmore\n");
    throw left(134);
  });
  expect(aborted).toEqual({
    said: [printed("stderr", "why\n")],
    code: 134,
    errors: "why\n",
  });
});

it("holds the runtime's own last words back until the end says whose they are", async () => {
  const words = "Unhandled Exception:\nSystem.StackOverflowException\nat F (int) [0x1] in <x>\n";
  const fell = await ran((_, write) => {
    write("stderr", words);
    throw new WebAssembly.RuntimeError("unreachable");
  });
  expect(fell.code).toBe(134);
  expect(fell.said).toEqual([
    { note: expect.stringMatching(/^Stack overflow\..*\n {3}at F\(int\)\n$/) },
  ]);
  // The program's own lines, which begin the same way.
  const own = await ran((_, write) => write("stderr", words));
  expect(own.said).toEqual([printed("stderr", words)]);
});
