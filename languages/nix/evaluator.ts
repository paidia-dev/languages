/** The worker one evaluation has to itself: nix.wasm (evaluator/main.cc). */
import { type Program, serveCommand } from "../command-worker.ts";
import createNix from "nix-glue";

interface Nix extends Program {
  callMain(argv: string[]): Promise<number>;
}

/**
 * JavaScript Promise Integration gives an evaluation new stacks, so that Nix's own limit on nested
 * calls holds. An engine without it runs the evaluator on the one stack it has: the glue asks for
 * these two names all the same.
 */
const wasm = WebAssembly as unknown as {
  Suspending?: new (f: object) => object;
  promising?: (f: (...args: unknown[]) => unknown) => (...args: unknown[]) => Promise<unknown>;
};
const stacks = typeof wasm.Suspending === "function";
if (!stacks) {
  wasm.Suspending = class {
    constructor(f: object) {
      // biome-ignore lint/correctness/noConstructorReturn: the import is the function itself.
      return f;
    }
  };
  wasm.promising =
    (f) =>
    async (...args) =>
      f(...args);
}

serveCommand<Nix>({
  create: createNix,
  run: (program, { argv }) => program.callMain(argv),
  options: () => ({ thisProgram: "nix-instantiate", stacks }),
  enough: 1 << 22,
});
