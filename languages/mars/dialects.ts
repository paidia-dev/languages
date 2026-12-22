/** The dialects by the name that a package's `config.json` gives. */
import type { Dialect } from "./dialect.ts";
import { mips } from "./mips.ts";
import { riscv } from "./riscv.ts";

export const DIALECTS: Record<Dialect["id"], Dialect> = { riscv, mips };
