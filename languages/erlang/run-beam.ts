/** The outputs on the BEAM, where the frame has threads (run.ts). */
import { startBeam } from "./popcorn.ts";
import { start } from "./run.ts";

start(() => startBeam(["kernel", "stdlib", "compiler", "eunit"], "playground"));
