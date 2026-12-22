/** Which of its package's variants a playground on a page runs, and what it passed over. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { serveDirectory, toNodeHandler } from "@paidia/core/serve";
import type { Locator } from "@playwright/test";

export interface Variant {
  index: number;
  lacks: string[];
  skipped: { index: number; kind: string; requires?: string[] }[];
}

/** The variant in the playground's snapshot, once its engine has started. */
export function variant(playground: Locator): Promise<Variant | null> {
  return playground.evaluate(async (element) => {
    type Pg = { select<T>(pick: (s: { variant?: T }) => T | undefined): { get(): T | undefined } };
    const pg = await (element as unknown as { ready: Promise<Pg> }).ready;
    return pg.select<Variant>((s) => s.variant).get() ?? null;
  });
}

/**
 * The e2e directory as a site serves it that isolates its pages whole: their frames then have
 * threads in every browser, not only where the browser isolates a frame by itself.
 */
export async function isolatedSite(): Promise<{ url: string; close(): Promise<void> }> {
  const handler = toNodeHandler(
    serveDirectory(process.env["E2E_DIR"] ?? ".cache/e2e", {
      base: "/",
      siteHeaders: () => ({
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      }),
    }),
  );
  const server = createServer((request, response) =>
    handler(request, response, () => response.writeHead(404).end()),
  );
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
