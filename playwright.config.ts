// The browser tests: tests/*.spec.ts on every language and the site, in
// Chromium, Firefox and WebKit from nixpkgs (modules/dev/playwright.nix). Two
// servers serve what tests/prepare.ts built (the framework's harness page and
// the built playgrounds directory): one with the full headers, one with
// none, since the frame must be contained on a host that sends no headers
// (the framework's docs/plan.md D6). A third serves the site
// (modules/dev/site.nix) when E2E_DOCS names it. The servers are the
// framework's (`@paidia/core/testing'), started by tests/serve.ts.
import { defineConfig, devices } from "@playwright/test";
import { DOCS, FULL, NONE, PORTS } from "./tests/sites.ts";

const dir = process.env["E2E_DIR"] ?? ".cache/e2e";
const docs = process.env["E2E_DOCS"];
const serve = "node tests/serve.ts";

export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: process.env["CI"] ? "line" : "list",
  timeout: 60_000,
  projects: [
    // The browser that readers have. Without `channel` it is `chrome-headless-shell`, another build, which
    // loses its page where WebAssembly breaks its memory's bounds or an engine crashes.
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command: `${serve} ${dir} ${PORTS.full} full`,
      url: `${FULL}/index.json`,
      reuseExistingServer: !process.env["CI"],
    },
    {
      command: `${serve} ${dir} ${PORTS.none} none`,
      url: `${NONE}/index.json`,
      reuseExistingServer: !process.env["CI"],
    },
    ...(docs
      ? [
          {
            command: `${serve} ${docs} ${PORTS.docs} docs /paidia/`,
            url: `${DOCS}/paidia/index.json`,
            reuseExistingServer: !process.env["CI"],
          },
        ]
      : []),
  ],
});
