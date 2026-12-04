// The languages' site, built by modules/dev/site.nix.
// Pages are Markdown with playground fences, and one page per language with
// its package's examples; no island, so no inline script. The strict policy
// is a header (public/_headers); the integration appends the frames' rules.
import { defineConfig } from "astro/config";
import playgrounds from "code-playgrounds/astro";

const dir = process.env["PLAYGROUNDS_DIR"];
if (!dir) throw new Error("PLAYGROUNDS_DIR: the built playgrounds directory");

export default defineConfig({
  integrations: [playgrounds({ dir, base: "/playgrounds/" })],
  // Stylesheets as files: a strict `style-src 'self'` allows no <style>.
  build: { inlineStylesheets: "never" },
  vite: { server: { fs: { allow: [".."] } } },
});
