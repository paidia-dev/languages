// Unit tests: plain TypeScript next to the code it tests (languages/, npm/). The
// browser-level tests are Playwright's (tests/).
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["languages/**/*.test.ts", "npm/*.test.ts"],
    // `nix flake check` runs this beside builds on a loaded machine: five
    // seconds is too tight for a test that starts a process or runs a property.
    testTimeout: 30_000,
  },
});
