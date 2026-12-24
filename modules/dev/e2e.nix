# The browser tests (tests/*.spec.ts) in Chromium, Firefox and WebKit from
# nixpkgs (playwright.nix), on the built languages and the site:
#
#   packages.e2e-playgrounds
#                      `packages.playgrounds' (the frames, the element and
#                      every language) with the packages of `e2ePackages':
#                      a language's package built with arguments (a module
#                      adds it there), which a spec loads by its id; and
#                      those that run only on a remote (`remotePackages',
#                      remote.nix)
#   checks.e2e         tests/prepare.ts puts that directory beside the
#                      framework's harness page (its `packages.test-harness');
#                      Playwright serves that twice (full headers, none) and
#                      the site once, and runs each language's specs. A
#                      remote package's spec starts a remote and a server of
#                      its own (tests/remote.ts).
#
# The dev shell's `e2e' runs the same against .cache/e2e; it builds the
# directory first, unless PLAYGROUNDS_DIR and E2E_HARNESS are
# set, and what the remote is made of, unless PAIDIA_REMOTE and
# PAIDIA_ENGINES are (remote.nix). The first time takes long: the
# remote's engines are 4 GiB of the Nix store (Lean, Rocq with MathComp).
{
  inputs,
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
      system,
      ...
    }:
    let
      # DejaVu, and fontconfig's own rules that map `serif', `sans-serif', `monospace'
      # and `system-ui' to an installed family (`makeFontsConf' leaves them out, as the
      # sandbox has no /etc/fonts/conf.d). Without the rules WebKit gives a generic
      # family a font with no ascent or descent: text has a width and no height, a
      # label cannot be clicked, and Playwright calls it hidden.
      fontsConf = pkgs.writeText "fonts.conf" ''
        <?xml version="1.0"?>
        <!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
        <fontconfig>
          <include>${pkgs.fontconfig.out}/etc/fonts/conf.d</include>
          <dir>${pkgs.dejavu_fonts}</dir>
          <cachedir prefix="xdg">fontconfig</cachedir>
        </fontconfig>
      '';

      playwrightEnv = {
        CI = "1";
        PLAYWRIGHT_BROWSERS_PATH = config.playwrightBrowsers;
        PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
        PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
        # Without a fontconfig, headless browsers in the sandbox render no
        # text and may close mid-test.
        FONTCONFIG_FILE = fontsConf;
        # WebKit (WebKitGTK) needs an EGL display even headless, and the
        # sandbox has no GPU driver: Mesa's software renderer, surfaceless.
        __EGL_VENDOR_LIBRARY_FILENAMES = "${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json";
        LD_LIBRARY_PATH = "${pkgs.mesa}/lib";
        EGL_PLATFORM = "surfaceless";
        LIBGL_ALWAYS_SOFTWARE = "1";
      };

      harness = inputs.paidia.packages.${system}.test-harness;
    in
    {
      options.e2ePackages = lib.mkOption {
        type = lib.types.listOf lib.types.package;
        default = [ ];
        description = "Language packages the browser tests serve beside packages.playgrounds' own.";
      };

      config = {
        # The framework's, here so that `nix build .#test-harness' and `.#remote' find them.
        packages = {
          test-harness = harness;
          e2e-playgrounds = cp.mkPlaygrounds pkgs {
            packages =
              map (id: config.packages.${id}) packageIds ++ config.e2ePackages ++ config.remotePackages;
          };
        }
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          inherit (inputs.paidia.packages.${system}) remote;
        };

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
          env =
            playwrightEnv
            // config.remoteEnv config.remotePackages
            // {
              PLAYGROUNDS_DIR = config.packages.e2e-playgrounds;
              E2E_HARNESS = harness;
              E2E_DOCS = config.packages.site;
              E2E_LANGUAGES = toString packageIds;
            };
        };

        devshells.default.commands = [
          {
            category = "verify";
            name = "e2e";
            help = "Playwright in Chromium, Firefox and WebKit (a file or --project narrows them)";
            command = ''
              cd "$PRJ_ROOT"
              : "''${PLAYGROUNDS_DIR:=$(nix build --no-link --print-out-paths ".#e2e-playgrounds")}"
              export PLAYGROUNDS_DIR
              : "''${E2E_HARNESS:=$(nix build --no-link --print-out-paths ".#test-harness")}"
              export E2E_HARNESS
              : "''${E2E_DOCS:=$(nix build --no-link --print-out-paths ".#site")}"
              export E2E_DOCS
              export E2E_LANGUAGES=${lib.escapeShellArg (toString packageIds)}
              ${lib.optionalString pkgs.stdenv.hostPlatform.isLinux ''
                : "''${PAIDIA_REMOTE:=$(nix build --no-link --print-out-paths ".#remote")/bin/paidia-remote}"
                export PAIDIA_REMOTE
                : "''${PAIDIA_ENGINES:=$(nix build --no-link --print-out-paths ".#remote-engines")}"
                export PAIDIA_ENGINES
              ''}
              node tests/prepare.ts .cache/e2e && exec playwright test "$@"
            '';
          }
        ];
      };
    };
}
