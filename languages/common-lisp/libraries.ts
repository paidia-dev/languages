/**
 * The site's own libraries (`sources` of the engine), compiled by ./library.ts, as files of ECL's
 * folder, where `require` finds them.
 */
export async function fetchLibraries(): Promise<Record<string, Uint8Array>> {
  const names = (await (await fetch("libraries.json")).json()) as string[];
  const files = names.map(async (name) => {
    const file = `${name}.fasc`;
    return [file, new Uint8Array(await (await fetch(file)).arrayBuffer())] as const;
  });
  return Object.fromEntries(await Promise.all(files));
}
