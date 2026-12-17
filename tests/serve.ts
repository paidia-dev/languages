/**
 * The browser tests' servers (playwright.config.ts), each the framework's test server
 * (`startTestServer` of `@paidia/core/testing`):
 *
 *   node tests/serve.ts <dir> <port> full   the playgrounds directory with the page's strict policy
 *   node tests/serve.ts <dir> <port> none   the same with no headers: the frame must still be
 *                                           contained (the framework's docs/plan.md D6)
 *   node tests/serve.ts <dir> <port> docs <base>
 *                                           the built site (E2E_DOCS) as the host serves it: the
 *                                           page's policy with Trusted Types enforced
 *                                           (`require-trusted-types-for 'script'; trusted-types
 *                                           paidia paidia-loader`, what `paidia headers
 *                                           --trusted-types` prints and site/public/_headers
 *                                           carries), so a page that needs more than the
 *                                           framework's two policies fails its test
 */
import { startTestServer } from "@paidia/core/testing";

const [dir = ".", port = "4310", mode = "full", base = "/paidia/"] = process.argv.slice(2);
if (mode !== "full" && mode !== "none" && mode !== "docs") {
  throw new Error(`unknown mode ${mode}: full, none or docs`);
}
const server = await startTestServer({
  dir,
  port: Number(port),
  mode: mode === "none" ? "none" : "full",
  ...(mode === "docs" ? { base, trustedTypes: true } : {}),
});
console.log(`serving ${dir} on ${server.url} (${mode})`);
