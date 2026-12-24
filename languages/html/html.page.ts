/** The outputs of `html`: the page and the tree a browser makes of it. */
import { draw } from "./page.ts";

declare const VERSION: string;

draw("html", VERSION);
