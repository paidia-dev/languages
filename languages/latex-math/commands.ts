/** Temml's own tables of commands, for completion and hover: the symbols, the functions, the macros, the environments. */
import environments from "temml/src/environments.js";
import functions from "temml/src/functions.js";
import macros from "temml/src/macros.js";
import symbols from "temml/src/symbols.js";

export interface Command {
  /** `\frac` */
  name: string;
  /** The symbol that it stands for. */
  symbol?: string;
  /** How many arguments follow in braces. */
  takes: number;
}

const COMMAND = /^\\[a-zA-Z]+$/;
const table = new Map<string, Command>();
for (const name of Object.keys(macros)) table.set(name, { name, takes: 0 });
for (const [name, { numArgs }] of Object.entries(functions))
  table.set(name, { name, takes: numArgs });
for (const [name, { replace }] of Object.entries(symbols.math))
  table.set(name, { name, takes: 0, ...(replace ? { symbol: replace } : {}) });

export const COMMANDS = [...table.values()].filter(({ name }) => COMMAND.test(name));
export const ENVIRONMENTS = Object.keys(environments);
export const command = (name: string) => table.get(name);
