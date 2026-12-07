/**
 * Serves the built site (E2E_DOCS) for playwright.config.ts as the host would: the
 * framework's test server with the page's policy and Trusted Types enforced
 * (`require-trusted-types-for 'script'; trusted-types paidia paidia-loader`, what
 * `paidia headers --trusted-types` prints and site/public/_headers carries), so a page
 * that needs more than the framework's two policies fails its test.
 *
 *   node tests/serve-docs.ts <dir> <port> <base>
 */
import { startTestServer } from "../node_modules/paidia/testing/serve.js";

const [dir = ".", port = "4312", base = "/paidia/"] = process.argv.slice(2);
const server = await startTestServer({
  dir,
  port: Number(port),
  mode: "full",
  base,
  trustedTypes: true,
});
console.log(`serving ${dir} on ${server.url} (full headers, Trusted Types)`);
