/**
 * A script without the functions that are the same in each, which are most of a small one: the
 * backend's own, before the first function that Idris code became, which has its name in a
 * comment (`/* Main.main : IO () *\/`).
 */
export function withoutSupport(script: string): string {
  const at = script.search(/^\/\* .+ \*\/$/m);
  const skipped = at < 0 ? 0 : (script.slice(0, at).match(/\n/g)?.length ?? 0);
  if (skipped === 0) return script;
  return `// The first ${skipped} lines, the backend's own functions, are left out.\n\n${script.slice(at)}`;
}
