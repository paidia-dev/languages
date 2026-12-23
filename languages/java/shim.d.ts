/** The JavaScript of TeaVM's runtime, beside teavm-javac's module (`build.ts` resolves it). */
declare module "teavm-runtime" {
  export interface LoadOptions {
    installImports?: (imports: Record<string, Record<string, unknown>>) => void;
    onExit?: (code: number) => void;
  }
  export function load(
    source: string | BufferSource,
    options?: LoadOptions,
  ): Promise<{ exports: Record<string, unknown>; module: WebAssembly.Module }>;
}

/** Vite's `?raw` import: the file's text. */
declare module "*.java?raw" {
  const text: string;
  export default text;
}
