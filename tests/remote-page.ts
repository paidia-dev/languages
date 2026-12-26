/**
 * What the spec of a package that runs on a remote only (docs/plan.md L23, L46) starts with: a
 * loopback remote (tests/remote.ts) and a page server that names it, for all the tests of the
 * file, and the package's playground on the harness page, run by the reader's press. The file is
 * skipped without the package or a remote.
 */
import type { Locator, Page } from "@playwright/test";
import { startTestServer } from "@paidia/core/testing";
import { expect, openHarness, test } from "./fixture.ts";
import { hasRemote, type LoopbackRemote, startRemote } from "./remote.ts";
import { hasPackage, PORTS } from "./sites.ts";

/** Checks `code` with a page's `tests` in the playground that `open` gave, by its button, and expects these verdicts. */
export async function expectChecked(
  page: Page,
  playground: Locator,
  {
    code,
    tests,
    verdicts,
  }: { code: string; tests: string; verdicts: { ok: boolean; says: string }[] },
) {
  await test.step("the page's tests give a verdict each", async () => {
    await page.evaluate((changes) => window.harness.update("remote", changes), { code, tests });
    await playground.getByRole("button", { name: /^Check/ }).click();
    const list = playground.locator('.pg-output[data-output="check"] li');
    await expect(list).toContainText(
      verdicts.map(({ says }) => says),
      { timeout: 60_000 },
    );
    await expect(list).toHaveClass(verdicts.map(({ ok }) => (ok ? /pg-ok/ : /pg-fail/)));
  });
}

/**
 * Gives what opens a playground of `id` with `code` and presses Run. Nothing is sent before the
 * press, and after it only to the remote.
 */
export function onRemote(id: string): (page: Page, code: string) => Promise<Locator> {
  test.skip(
    !hasPackage(id) || !hasRemote(),
    `no ${id} package in the e2e directory, or no remote (PAIDIA_REMOTE, PAIDIA_ENGINES)`,
  );
  let loopback: LoopbackRemote;
  let server: Awaited<ReturnType<typeof startTestServer>>;
  test.beforeAll(async () => {
    loopback = await startRemote([`http://127.0.0.1:${PORTS.remote}`]);
    server = await startTestServer({
      dir: process.env["E2E_DIR"] ?? ".cache/e2e",
      port: PORTS.remote,
      remote: loopback.remote,
    });
  });
  test.afterAll(async () => {
    await server?.close();
    await loopback?.close();
  });

  return async (page, code) => {
    const sockets: string[] = [];
    page.on("websocket", (socket) => sockets.push(socket.url()));
    await openHarness(page, server.url);
    await page.evaluate(
      ({ id, code }) => window.harness.playground(id, "remote", { code, remote: true }),
      { id, code },
    );
    const playground = page.locator("#remote");
    // The press that runs it is the reader's yes: the button says where.
    const { host } = new URL(loopback.remote.url);
    const run = playground.locator(".pg-run");
    await expect(run).toHaveAccessibleName(`Run on ${host}`);
    expect(sockets).toEqual([]);
    await run.click();
    await expect.poll(() => [...new Set(sockets.map((url) => new URL(url).host))]).toEqual([host]);
    return playground;
  };
}
