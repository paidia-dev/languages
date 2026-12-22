/** Elixir's compiler and library on the BEAM, answered by `playground_elixir.ex`. */
import type { Machine } from "../erlang/machine.ts";
import { startBeam } from "../erlang/popcorn.ts";

/** The program's name to the compiler, so in its messages and stack traces. */
export const FILE = "main.exs";

const APPLICATIONS = ["kernel", "stdlib", "compiler", "elixir", "logger", "eex", "ex_unit"];

export const startElixir = (): Promise<Machine> => startBeam(APPLICATIONS, "playground_elixir");
