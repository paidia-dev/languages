/** What the build gives in place of these names (./build.ts). */

/** The JavaScript that dart2wasm writes beside the compiler's module. */
declare module "dart-compiler" {
  export function compile(
    wasm: Uint8Array,
  ): Promise<{ instantiate(imports: object): Promise<{ invokeMain(...argv: string[]): void }> }>;
}

/** The same beside the language server's. */
declare module "dart-server" {
  export * from "dart-compiler";
}

/** The test dart2wasm writes of the browser. */
declare module "dart-support" {
  const supported: boolean;
  export default supported;
}
