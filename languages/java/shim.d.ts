/** The JavaScript of TeaVM's runtime, beside teavm-javac's module (`build.ts` resolves it). */
declare module "teavm-runtime" {
  export interface LoadOptions {
    stackDeobfuscator?: { enabled: boolean; path: string; infoLocation?: "embedded" };
    installImports?: (imports: Record<string, Record<string, unknown>>) => void;
    onExit?: (code: number) => void;
  }
  export function load(
    source: string | BufferSource,
    options?: LoadOptions,
  ): Promise<{ exports: Record<string, unknown> }>;
}
