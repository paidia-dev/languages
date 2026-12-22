/**
 * The JavaScript that GHC's post-link step writes for rzk.wasm (`foreign import javascript`). Nix
 * links it where the build resolves it (modules/languages/rzk.nix).
 */
declare module "rzk-jsffi" {
  /** The module's imports, on an object that gets the instance's exports once there are any. */
  export default function glue(exports: Record<string, unknown>): WebAssembly.ModuleImports;
}
