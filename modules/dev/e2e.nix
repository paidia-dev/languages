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
#   packages.e2e-films  a second such directory, with Python with Manim alone:
#                      its build lets that package draw, which no other
#                      does here (docs/plan.md L171)
#   checks.e2e-<browser>
#                      the specs, a check per browser, side by side: each has
#                      its own sandbox and so its own loopback, and the ports
#                      of tests/sites.ts never meet.
#                      tests/prepare.ts puts that directory beside the
#                      framework's harness page (its `packages.test-harness');
#                      Playwright serves that twice (full headers, none) and
#                      the site once, and runs each language's specs. A
#                      remote package's spec starts a remote and a server of
#                      its own (tests/remote.ts).
#
# The dev shell's `e2e' runs the same against .cache/e2e; it builds the
# directories first, unless PLAYGROUNDS_DIR, E2E_HARNESS and E2E_FILMS
# are set, and what the remote is made of, unless PAIDIA_REMOTE and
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
      harness = inputs.paidia.packages.${system}.test-harness;
      browsers = [
        "chromium"
        "firefox"
        "webkit"
      ];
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
          e2e-films = cp.mkPlaygrounds pkgs {
            packages = [ config.packages.python-manim ];
            sandbox.renderers = [ "python-manim" ];
          };
        }
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          inherit (inputs.paidia.packages.${system}) remote;
        };

        checks = lib.listToAttrs (
          map (
            browser:
            lib.nameValuePair "e2e-${browser}" (
              config.npmTask {
                name = "e2e-${browser}";
                full = true;
                sources = lib.fileset.unions [
                  config.fileSets.npm
                  ../../tests
                  ../../playwright.config.ts
                ];
                script = ''
                  export HOME=$TMPDIR
                  node tests/prepare.ts $TMPDIR/e2e
                  E2E_DIR=$TMPDIR/e2e npm run e2e -- --project ${browser} --reporter=line || {
                    for f in test-results/*/error-context.md; do
                      [ -e "$f" ] && { echo "== $f"; cat "$f"; }
                    done
                    exit 1
                  }
                '';
                env =
                  config.playwrightEnv
                  // config.remoteEnv config.remotePackages
                  // {
                    PLAYGROUNDS_DIR = config.packages.e2e-playgrounds;
                    E2E_HARNESS = harness;
                    E2E_FILMS = config.packages.e2e-films;
                    E2E_DOCS = config.packages.site;
                    E2E_LANGUAGES = toString packageIds;
                  };
              }
            )
          ) browsers
        );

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
              : "''${E2E_FILMS:=$(nix build --no-link --print-out-paths ".#e2e-films")}"
              export E2E_FILMS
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
