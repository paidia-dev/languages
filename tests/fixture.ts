/**
 * What every spec here starts from: Playwright's `test` with one thing more, and the framework's
 * harness page.
 *
 *   import { expect, openHarness, test } from "./fixture.ts";
 *
 * A test fails at its end if a page it opened violated its Content-Security-Policy or, where the
 * server enforces them, Trusted Types. No spec has to ask for that; Biome refuses `test` from
 * `@playwright/test` in this directory. `policy.spec.ts` proves it. A test that tries what the policy
 * forbids names the violations it means to cause: `policy.provokes(/connect-src/)`.
 */
import { test as base, expect, type Page } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { FULL } from "./sites.ts";

export { expect };

interface Policy {
  /** The violations whose text one of these matches are the test's own, and do not fail it. */
  provokes(...own: RegExp[]): void;
}

export const test = base.extend<{ policy: Policy }>({
  policy: [
    async ({ context }, use) => {
      const violations: string[] = [];
      // Some browsers tell a violation of Trusted Types only as an event.
      await context.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) => {
          console.error(`Content-Security-Policy: ${e.violatedDirective} ${e.blockedURI}`);
        });
      });
      context.on("console", (message) => {
        const text = message.text();
        if (
          /Content.Security.Policy|Refused to|Trusted.?(Types|HTML|Script)/i.test(text) &&
          // Firefox notes that X-Frame-Options yields to frame-ancestors (the framework's D18): by design.
          !/Ignoring .x-frame-options./i.test(text)
        )
          violations.push(text);
      });
      const provoked: RegExp[] = [];
      await use({ provokes: (...own) => void provoked.push(...own) });
      // A violation is told a moment later: each document answers once it has told its own.
      const documents = context.pages().flatMap((page) => page.frames());
      await Promise.allSettled(
        documents.map((frame) => frame.evaluate(() => new Promise((told) => setTimeout(told)))),
      );
      const others = violations.filter((text) => !provoked.some((own) => own.test(text)));
      expect(others, others.join("\n")).toEqual([]);
    },
    { auto: true },
  ],
});

/** Opens the harness page of a server (sites.ts) and waits until `window.harness` is there. */
export async function openHarness(page: Page, site: string = FULL): Promise<void> {
  await openPage(page, `${site}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
}
