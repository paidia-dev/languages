/**
 * The libraries that a site added (docs/plan.md L28), as the messages about one that is not there name them.
 * `libraries.json` lists them, and is an empty list without any (modules/languages/_python/package.nix).
 */
import { available, type Library } from "../libraries.ts";

export type Added = Pick<Library, "name" | "modules">;

export const added = async (): Promise<Added[]> =>
  (await fetch("libraries.json")).json() as Promise<Added[]>;

/** What there is to import, in a sentence. */
export function thereIs(libraries: readonly Added[]): string {
  const names = available(libraries);
  return names === ""
    ? "This playground has Python's standard library, and no other."
    : `This playground has ${names}, besides the standard library.`;
}
