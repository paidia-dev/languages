/** What Emscripten writes beside nix.wasm (packages.nix-evaluator); the build gives its path. */
declare module "nix-glue" {
  const create: <P>(options: object) => Promise<P>;
  export default create;
}
