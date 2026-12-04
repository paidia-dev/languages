/**
 * The test servers (playwright.config.ts): the playgrounds directory with the
 * full headers, the same with none, and the site (E2E_DOCS) when set. Their
 * ports come from E2E_PORT (default 4310, and the next two), so that runs in
 * several checkouts at once do not share servers.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const port = Number(process.env["E2E_PORT"] ?? 4310);

export const FULL = `http://127.0.0.1:${port}`;
export const NONE = `http://127.0.0.1:${port + 1}`;
export const DOCS = `http://127.0.0.1:${port + 2}`;
export const PORTS = { full: port, none: port + 1, docs: port + 2 };

/** Whether the e2e directory has the package (its `index.json`): a language's specs skip without it. */
export function hasPackage(id: string): boolean {
  try {
    const index = JSON.parse(
      readFileSync(join(process.env["E2E_DIR"] ?? ".cache/e2e", "index.json"), "utf8"),
    ) as { packages: { id: string }[] };
    return index.packages.some((p) => p.id === id);
  } catch {
    return false;
  }
}
