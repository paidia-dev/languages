/** The editor's server on AtomVM, in every browser (lsp.ts). */
import { startAtomVM } from "./atomvm.ts";
import { start } from "./lsp.ts";

start(startAtomVM);
