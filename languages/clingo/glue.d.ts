/** What Emscripten writes beside clingo.wasm (packages.clingo-wasm); the build gives its path. */
declare module "clingo-glue" {
  const create: <P>(options: object) => Promise<P>;
  export default create;
}
