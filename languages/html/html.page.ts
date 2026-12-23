/** The outputs of `html`: the page and the tree a browser makes of it. */
import type { OutputDecl } from "@paidia/protocol";
import { draw } from "./page.ts";

declare const VERSION: string;
declare const OUTPUTS: OutputDecl[];

draw("html", VERSION, OUTPUTS);
