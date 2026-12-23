# The languages' site (site/): an Astro site built the way a consuming one is
# (the framework's tests/consumer, its docs/plan.md D35, D36), with every
# language's examples as playgrounds.
#
#   packages.site   the built site, with the playgrounds at /paidia/ and
#                   the headers for Cloudflare or Netlify in _headers
#   checks.site     a page per language, the results of the notebooks' cells
#                   computed by the build, the strict policy and the frames'
#                   rules in _headers, no inline script, style element or
#                   style attribute
#   checks.playgrounds-site
#                   `lib.checkSite': the site serves the playgrounds as
#                   Cloudflare would (the framework's D68; the integration
#                   verifies it too)
#
# To change the site's dependencies: link the framework's `npm-core',
# `npm-astro', `npm-protocol' and `npm-worker' packages to
# site/.paidia-core, site/.paidia-astro, site/.paidia-protocol and
# site/.paidia-worker and write the lock as docs/guide.md says for the root
# (the lock only).
{
  cp,
  packageIds,
  ...
}:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      root = ../../site;
      lockFiles = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions [
          (root + "/package.json")
          (root + "/package-lock.json")
        ];
      };
      sources = lib.fileset.toSource {
        root = ../../.;
        fileset = lib.fileset.unions [
          (root + "/package.json")
          (root + "/astro.config.ts")
          (root + "/src")
          (root + "/public")
        ];
      };
      nodeModules = cp.mkNodeModules pkgs { npmRoot = lockFiles; };
    in
    {
      packages.site = pkgs.runCommand "playgrounds-site" { nativeBuildInputs = [ config.nodejs ]; } ''
        cp -r ${sources} src
        chmod -R u+w src
        cd src/site
        # A real directory with one link per entry: Astro writes its caches into it.
        mkdir node_modules
        ln -s ${nodeModules}/node_modules/* node_modules/
        export HOME=$TMPDIR ASTRO_TELEMETRY_DISABLED=1
        PLAYGROUNDS_DIR=${config.packages.playgrounds} node node_modules/astro/bin/astro.mjs build
        cp -r dist $out
      '';

      checks.playgrounds-site = cp.checkSite pkgs {
        site = config.packages.site;
        base = "/paidia/";
      };

      checks.site = pkgs.runCommand "check-site" { } ''
        site=${config.packages.site}
        fail() { echo "site: $*" >&2; exit 1; }
        for id in ${lib.escapeShellArgs packageIds}; do
          grep -q "<paidia-playground language=\"$id\"" $site/languages/$id/index.html \
            || fail "no playground on /languages/$id/"
        done
        grep -q '<paidia-playground' $site/index.html || fail "no playground on the home page"
        cells=$(grep -o '<paidia-playground[^>]* precompute' $site/notebook/index.html | wc -l)
        computed=$(grep -o '<template data-outputs>' $site/notebook/index.html | wc -l)
        [[ $cells -gt 0 && $computed == "$cells" ]] \
          || fail "/notebook/ has the results of $computed of its $cells cells"
        grep -q "default-src 'none'" $site/_headers || fail "no page policy in _headers"
        grep -q 'frame-ancestors' $site/_headers || fail "no frame rules in _headers"
        if grep -l '<script>\|<style\| style=' $site/index.html $site/notebook/index.html $site/languages/*/index.html; then
          fail "an inline script, style element or style attribute, which the policy refuses"
        fi
        touch $out
      '';
    };
}
