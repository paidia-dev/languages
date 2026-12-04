/**
 * The OxCaml package's toplevel worker: the OCaml package's glue, for OxCaml. It runs
 * each part as the structures of a compiled file, since OxCaml infers modes across
 * a structure (the framework's docs/plan.md D25).
 */
import { start } from "../ocaml/glue.ts";

start("oxcaml", true);
