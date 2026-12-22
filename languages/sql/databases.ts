/**
 * A site's own databases (docs/plan.md L62), which a script opens as SQLite opens a file:
 *
 *   ATTACH 'shop' AS shop;
 *
 * Each is a file of the package in SQLite's own format (./libraries.ts). The script gets a copy of
 * it in memory, gone with the connection: what one run changes, the next does not see.
 */
import { available, type Library, listLibraries } from "../libraries.ts";
import type { Connection } from "./engine.ts";
import { attachment, refusal } from "./script.ts";
import type { Token } from "./text.ts";

/** The databases there are, by the name that ATTACH takes. */
export type Databases = ReadonlyMap<string, Uint8Array>;

export async function loadDatabases(): Promise<Databases> {
  const databases = (await listLibraries()).flatMap(({ name, files }: Library) =>
    files.map(async (path) => [name, await (await fetch(path)).bytes()] as const),
  );
  return new Map(await Promise.all(databases));
}

/** Why a statement may not run here, or undefined: refusal, with the databases there are. */
export function refused(tokens: Token[], databases: Databases): string | undefined {
  const file = attachment(tokens)?.file;
  if (file !== undefined && databases.has(file)) return undefined;
  const reason = refusal(tokens);
  if (reason === undefined || databases.size === 0 || file === undefined) return reason;
  const names = available([...databases.keys()].map((name) => ({ modules: [name] }) as Library));
  return `no such database: ${file}. This playground has ${names}`;
}

/** Opens the database of an ATTACH; false if the statement names none of them. */
export function attach(
  db: Connection,
  text: string,
  tokens: Token[],
  databases: Databases,
): boolean {
  const opened = attachment(tokens);
  const bytes = opened && databases.get(opened.file);
  if (!bytes) return false;
  db.attach(bytes, text.slice(opened.rest, tokens.at(-1)?.end));
  return true;
}
