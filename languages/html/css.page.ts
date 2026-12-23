/** The outputs of `css`: the page that the rules are for. */
import type { OutputDecl } from "@paidia/protocol";
import { draw } from "./page.ts";

declare const VERSION: string;
declare const OUTPUTS: OutputDecl[];

draw("css", VERSION, OUTPUTS);
