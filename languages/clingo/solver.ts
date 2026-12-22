/** The worker one run of clingo has to itself: clingo.wasm's command (playground.cpp). */
import { type Program, serveCommand } from "../command-worker.ts";
import createClingo from "clingo-glue";

interface Clingo extends Program {
  callMain(argv: string[]): number;
}

serveCommand<Clingo>({
  create: createClingo,
  run: (program, { argv }) => program.callMain(argv),
  options: () => ({ thisProgram: "clingo" }),
  enough: 1 << 22,
});
