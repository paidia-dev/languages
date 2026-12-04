/**
 * Which of a package's own modules a failed compile names (stdlib.ts,
 * `onReject`). The compiler's messages hold the source path of the module an
 * error is in (`my/lib.kk(3,5): error: …`); that module is rejected.
 */
export function namedModules(text: string, modules: readonly string[]): string[] {
  return modules.filter((module) => text.includes(`${module}.kk`));
}
