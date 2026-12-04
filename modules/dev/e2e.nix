# The browser tests (tests/*.spec.ts) in Chromium, Firefox and WebKit from
# nixpkgs (playwright.nix), on the built languages and the site:
#
#   checks.e2e         tests/prepare.ts puts the built playgrounds directory
#                      (`packages.playgrounds': the frames, the element and
#                      every language) beside the framework's harness page
#                      (its `packages.test-harness'); Playwright serves that
#                      twice (full headers, none) and the site once, and
#                      runs each language's specs.
#
# The dev shell's `e2e' runs the same against .cache/e2e; it builds the
# playgrounds directory first (a minute, once), unless PLAYGROUNDS_DIR and
# E2E_HARNESS are set.
{ inputs, ... }:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      system,
      ...
    }:
    let
      playwrightEnv = {
        CI = "1";
        PLAYWRIGHT_BROWSERS_PATH = config.playwrightBrowsers;
        PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
        PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
        # Without a fontconfig, headless browsers in the sandbox render no
        # text and may close mid-test.
        FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        # WebKit (WebKitGTK) needs an EGL display even headless, and the
        # sandbox has no GPU driver: Mesa's software renderer, surfaceless.
        __EGL_VENDOR_LIBRARY_FILENAMES = "${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json";
        LD_LIBRARY_PATH = "${pkgs.mesa}/lib";
        EGL_PLATFORM = "surfaceless";
        LIBGL_ALWAYS_SOFTWARE = "1";
      };

      harness = inputs.code-playgrounds.packages.${system}.test-harness;
    in
    {
      # The framework's, here so that `nix build .#test-harness' finds it.
      packages.test-harness = harness;

      checks.e2e = config.npmTask {
        name = "e2e";
        full = true;
        sources = lib.fileset.unions [
          config.fileSets.npm
          ../../tests
          ../../playwright.config.ts
        ];
        script = ''
          export HOME=$TMPDIR
          node tests/prepare.ts $TMPDIR/e2e
          E2E_DIR=$TMPDIR/e2e npm run e2e -- --reporter=line || {
            for f in test-results/*/error-context.md; do
              [ -e "$f" ] && { echo "== $f"; cat "$f"; }
            done
            exit 1
          }
        '';
        env = playwrightEnv // {
          PLAYGROUNDS_DIR = config.packages.playgrounds;
          E2E_HARNESS = harness;
          E2E_DOCS = config.packages.site;
        };
      };

      devshells.default.commands = [
        {
          category = "verify";
          name = "e2e";
          help = "Playwright in Chromium, Firefox and WebKit (a file or --project narrows them)";
          command = ''
            cd "$PRJ_ROOT"
            : "''${PLAYGROUNDS_DIR:=$(nix build --no-link --print-out-paths ".#playgrounds")}"
            export PLAYGROUNDS_DIR
            : "''${E2E_HARNESS:=$(nix build --no-link --print-out-paths ".#test-harness")}"
            export E2E_HARNESS
            : "''${E2E_DOCS:=$(nix build --no-link --print-out-paths ".#site")}"
            export E2E_DOCS
            node tests/prepare.ts .cache/e2e && exec playwright test "$@"
          '';
        }
      ];
    };
}
