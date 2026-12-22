/** The editor's server on the BEAM, where the frame has threads (lsp.ts). */
import { start } from "./lsp.ts";
import { startBeam } from "./popcorn.ts";

start(() => startBeam(["kernel", "stdlib", "compiler", "eunit"], "playground"));
