/** The outputs the worker declares: the manifest's, from one file (outputs.json). */
import type { OutputDecl } from "@code-playgrounds/protocol";
import outputs from "./outputs.json" with { type: "json" };

export const OUTPUTS = outputs as OutputDecl[];
