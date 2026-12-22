/** What Emscripten writes beside minizinc.wasm (packages.minizinc-wasm); the build gives its path. */
declare module "minizinc-glue" {
  const create: <P>(options: object) => Promise<P>;
  export default create;
}
