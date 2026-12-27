# The development shell (`numtide/devshell'), entered by direnv through
# .envrc, or by hand with `nix develop'. `menu' lists the commands.
#
# Every tool comes from here: jj, Node.js (node-modules.nix's `nodejs'),
# Biome and the TypeScript language server for Claude Code; treefmt comes
# from treefmt.nix, Playwright's browsers from playwright.nix. The npm
# packages' own binaries (vitest, tsc, playwright, and `paidia', the
# framework's command for checking a package) come through node_modules/.bin.
#
# On entry the shell links node_modules from the store
# (`packages.node-modules') into ./node_modules, one symlink per entry, so the
# directory stays writable for Vite's caches; a garbage collector's root at
# .cache/node-modules holds the store's copy. Nix reads the flake through the
# git index, which only a jj command writes, so `check' snapshots the working
# copy first. Command names avoid shell builtins (`test'), hence `tests'.
#
#   tests, lint, check   the verify commands; `e2e' is defined in e2e.nix, `outdated' in
#                        outdated.nix
#   up                   update flake.lock and nix/inputs/flake.lock and commit them with jj
#   cache-push           push what a site fetches to the binary cache (docs/plan.md L7,
#                        L65); `cache-push --list' prints it with the sizes
{ inputs, ... }:
{
  imports = [ inputs.devshell.flakeModule ];

  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      nodeModules = "${config.packages.node-modules}/node_modules";
      # This repository's package.json names it; another project that enters
      # this shell has its own, and keeps its node_modules.
      packageName = (lib.importJSON ../../package.json).name;
      # The store paths of earlier node_modules of this repository (their
      # names say so); a link into any other store path is not this shell's.
      ownStorePaths = "${builtins.storeDir}/*-${lib.getName config.packages.node-modules}-*";
    in
    {
      devshells.default = {
        devshell.packages = [
          pkgs.jujutsu
          config.nodejs
          pkgs.biome
          pkgs.typescript-language-server
          pkgs.cachix
        ];

        # `nix develop' sets PRJ_ROOT to the directory it is run from; every
        # command goes through PRJ_ROOT, so it is corrected first, to the
        # nearest directory up holding flake.nix.
        devshell.startup.prj-root.text = ''
          root=$PRJ_ROOT
          while [ "$root" != / ] && [ ! -e "$root/flake.nix" ]; do root=''${root%/*}; root=''${root:-/}; done
          [ -e "$root/flake.nix" ] && export PRJ_ROOT=$root
        '';

        # The temporary exception to the npm age gate (`before=` in the .npmrc
        # files) ends on 2027-01-15: from then, say so until the lines are gone.
        devshell.startup.age-gate.deps = [ "prj-root" ];
        devshell.startup.age-gate.text = ''
          if [ "$(date -u +%Y%m%d)" -ge 20270115 ] \
            && grep -qs '^before=' "$PRJ_ROOT/.npmrc" "$PRJ_ROOT/site/.npmrc"; then
            echo "The age-gate exception ended on 2027-01-15: delete the before= lines in the .npmrc files, and the note in .claude/rules/typescript.md." >&2
          fi
        '';

        devshell.startup.node-modules.deps = [ "prj-root" ];
        devshell.startup.node-modules.text = ''
          # Only in this repository: the project the shell is entered from has
          # its own package.json, and its node_modules is not ours to link or clean.
          if grep -qs '"name": *"${packageName}"' "$PRJ_ROOT/package.json"; then
            nm="$PRJ_ROOT/node_modules"
            mkdir -p "$nm" "$PRJ_ROOT/.cache"
            nix-store --add-root "$PRJ_ROOT/.cache/node-modules" --realise ${config.packages.node-modules} >/dev/null \
              || echo "could not root node_modules at .cache/node-modules" >&2
            for entry in ${nodeModules}/* ${nodeModules}/.[!.]*; do
              [ -e "$entry" ] || continue
              link="$nm/''${entry##*/}"
              if [ -e "$link" ] && [ ! -L "$link" ]; then
                echo "node_modules/''${entry##*/} is not a link into the store; leaving it alone" >&2
                continue
              fi
              ln -sfn "$entry" "$link"
            done
            # Links into an older node_modules of this repository are stale; any other link is left.
            for link in "$nm"/* "$nm"/.[!.]*; do
              [ -L "$link" ] || continue
              case "$(readlink "$link")" in
                ${nodeModules}/*) ;;
                ${ownStorePaths}) rm "$link" ;;
              esac
            done
          fi
        '';

        env = [
          {
            name = "PATH";
            prefix = "${nodeModules}/.bin";
          }
          {
            name = "ASTRO_TELEMETRY_DISABLED";
            value = "1";
          }
        ];

        commands = [
          {
            category = "verify";
            name = "tests";
            help = "vitest: the unit tests (a file or -t NAME narrows them)";
            command = ''cd "$PRJ_ROOT" && exec vitest run "$@"'';
          }
          {
            category = "verify";
            name = "lint";
            help = "biome lint, then tsc --noEmit (strict TypeScript over the repo)";
            command = ''cd "$PRJ_ROOT" && biome lint --error-on-warnings && tsc --noEmit'';
          }
          {
            category = "verify";
            name = "check";
            help = "Snapshot the working copy so nix sees new files, then run every flake check";
            command = ''
              jj util snapshot >/dev/null 2>&1 || true
              nix flake check --max-jobs auto --cores 0 "$@"
            '';
          }
          {
            category = "maintain";
            name = "up";
            help = "Update this flake and its partition's inputs (nix/inputs), and commit the lock files (jj)";
            # `nix flake update --commit-lock-file' makes a *git* commit,
            # which bypasses jj; this reproduces its message with jj instead.
            command = ''
              set -eu
              isolated=0
              if [ -n "$(jj diff -r @ --name-only)" ] || \
                 [ -n "$(jj log --no-graph -r @ -T description)" ]; then
                jj new
                isolated=1
              fi
              err=$(mktemp)
              trap 'rm -f "$err"' EXIT
              # The root's lock, and the partition's (nix/inputs): nixpkgs and
              # flake-parts must stay at one revision in both (checks.partition-pins).
              if ! { nix flake update && nix flake update --flake ./nix/inputs; } 2>"$err"; then
                cat "$err" >&2
                if [ "$isolated" = 1 ]; then jj abandon; fi
                exit 1
              fi
              cat "$err" >&2
              if [ -z "$(jj diff -r @ --name-only)" ]; then
                echo "flake.lock is already up to date; nothing to commit."
                if [ "$isolated" = 1 ]; then jj abandon; fi
                exit 0
              fi
              # Only the inputs that moved: nix also prints warnings and local paths here.
              updates=$(grep -E '^(•|  →|    )' "$err" || true)
              if [ -n "$updates" ]; then
                msg="flake.lock: Update

              Flake lock file updates:

              $updates"
              else
                msg="flake.lock: Update"
              fi
              jj commit -m "$msg"
            '';
          }
          {
            category = "maintain";
            name = "cache-push";
            help = "Build what a site fetches, the packages and the parts that one with libraries of its own builds from (checks.cache-parts), and push it to the Cachix cache paidia; --list prints the paths and their sizes, and uploads nothing";
            # Each path goes with all it refers to. What cache.nixos.org holds is
            # left out, as a site reads that too (docs/plan.md L7, L65).
            command = ''
              set -euo pipefail
              case "''${1:-}" in
                "" | --list) mode=''${1:-} ;;
                *)
                  echo "usage: cache-push [--list]" >&2
                  exit 2
                  ;;
              esac
              # cachix takes its token from CACHIX_AUTH_TOKEN or from what `cachix
              # authtoken' stored: fail before the build when there is neither.
              if [ -z "$mode" ] && [ -z "''${CACHIX_AUTH_TOKEN:-}" ] && [ ! -e "''${XDG_CONFIG_HOME:-$HOME/.config}/cachix/cachix.dhall" ]; then
                echo "cache-push: no Cachix token: set CACHIX_AUTH_TOKEN for this run" >&2
                exit 1
              fi
              cd "$PRJ_ROOT"
              jj util snapshot >/dev/null 2>&1 || true
              work=$(mktemp -d)
              trap 'rm -rf "$work"' EXIT

              # Those of the paths in the file $2 that the cache $1 holds. The query makes each
              # question a new one: the servers before a cache remember what was not there.
              held() {
                if [ ! -s "$2" ]; then return; fi
                sed "s|^/nix/store/\([^-]*\)-.*|url = \"$1/\1.narinfo?$RANDOM$RANDOM\"\noutput = \"/dev/null\"|" "$2" > "$work/asked"
                ${lib.getExe pkgs.curl} --config "$work/asked" --parallel --silent --show-error --retry 3 \
                  --write-out '%{http_code} %{url}\n' > "$work/answers"
                if grep -v '^\(200\|404\) ' "$work/answers" >&2; then
                  echo "cache-push: $1 did not answer" >&2
                  exit 1
                fi
                sed -n 's|^200 .*/\(.*\)\.narinfo?.*$|/nix/store/\1|p' "$work/answers" > "$work/hashes"
                grep -Ff "$work/hashes" "$2" || true
              }
              # The lines of the file $2 whose first word is no line of the file $1.
              without() { awk 'FILENAME == ARGV[1] { drop[$1]; next } !($1 in drop)' "$1" "$2"; }

              list=$(nix build --no-link --print-out-paths .#checks.${pkgs.stdenv.hostPlatform.system}.cache-parts)
              cut -d' ' -f1 "$list" > "$work/all"
              held https://cache.nixos.org "$work/all" > "$work/upstream"
              without "$work/upstream" "$list" > "$work/ours"
              if [ -z "$mode" ]; then
                cut -d' ' -f2 "$work/ours" | xargs nix build --no-link --max-jobs auto
              fi

              # With --list, what is not built is named as such, and has no size.
              cut -d' ' -f1 "$work/ours" | xargs -r nix-store --check-validity --print-invalid > "$work/absent"
              without "$work/absent" "$work/ours" | cut -d' ' -f1 > "$work/built"
              # What cachix uploads: the closure, but for what cache.nixos.org holds (its signature says so,
              # or its answer, for a path built here all the same) or is there already.
              xargs -r nix path-info --recursive --size --sigs < "$work/built" |
                awk '!/cache\.nixos\.org-1:/ { print $1, $2 }' > "$work/unsigned"
              cut -d' ' -f1 "$work/unsigned" > "$work/asking"
              held https://cache.nixos.org "$work/asking" > "$work/upstream"
              without "$work/upstream" "$work/unsigned" > "$work/sizes"
              cut -d' ' -f1 "$work/sizes" > "$work/closure"
              held https://paidia.cachix.org "$work/closure" > "$work/there"
              without "$work/there" "$work/sizes" > "$work/new"
              if [ -n "$mode" ]; then
                {
                  awk 'FILENAME == ARGV[1] { new[$1]; next }
                    FILENAME == ARGV[2] { who[$1] = $3; next }
                    { printf "%9.1f MB  %-9s  %s  %s\n", $2 / 1e6, $1 in new ? "new" : "in cache", $1, $1 in who ? who[$1] : "(another path refers to it)" }' \
                    "$work/new" "$work/ours" "$work/sizes" | sort -rn
                  without "$work/built" "$work/ours" | awk '{ printf "%12s  %-9s  %s  %s\n", "", "not built", $1, $3 }'
                }
              fi
              total() { awk '{ size += $2 } END { printf "%d paths, %.1f MB unpacked", NR, size / 1e6 }' "$1"; }
              echo "cache-push: $(total "$work/sizes"); to upload: $(total "$work/new")"
              if [ -s "$work/absent" ]; then
                echo "cache-push: $(wc -l < "$work/absent") paths are not built here and not counted"
              fi
              if [ -n "$mode" ]; then exit; fi

              xargs cachix push paidia < "$work/built"
              # Every path must now be in the cache. A push that left one out fails
              # here, naming it.
              held https://paidia.cachix.org "$work/closure" > "$work/there"
              if without "$work/there" "$work/closure" | grep . >&2; then
                echo "cache-push: these are not in the cache after the push" >&2
                exit 1
              fi
              echo "cache-push: every path is in the cache"
            '';
          }
        ];
      };

      # The startup that links node_modules, run against two projects: another
      # project's package.json and links are left as they are; this
      # repository's get the links, and only its own stale ones are removed.
      checks.devshell-node-modules =
        pkgs.runCommand "check-devshell-node-modules" { nativeBuildInputs = [ pkgs.bash ]; }
          ''
            startup=${pkgs.writeText "node-modules-startup.sh" config.devshells.default.devshell.startup.node-modules.text}
            stale=${builtins.storeDir}/zzzz-${lib.getName config.packages.node-modules}-0.0.1/node_modules/stale
            foreign=${builtins.storeDir}/zzzz-another-project/node_modules/foreign
            project() {
              mkdir -p "$1/node_modules"
              echo "{\"name\": \"$2\"}" > "$1/package.json"
              ln -s $stale "$1/node_modules/stale"
              ln -s $foreign "$1/node_modules/foreign"
            }

            project other other
            PRJ_ROOT=$PWD/other bash $startup 2>/dev/null
            [ "$(readlink other/node_modules/stale)" = $stale ] || { echo "another project's link was removed" >&2; exit 1; }
            [ "$(readlink other/node_modules/foreign)" = $foreign ] || { echo "another project's link was changed" >&2; exit 1; }
            [ ! -e other/.cache ] || { echo "another project got a .cache" >&2; exit 1; }
            [ "$(ls other/node_modules | wc -l)" = 2 ] || { echo "another project got links" >&2; exit 1; }

            project ours ${packageName}
            PRJ_ROOT=$PWD/ours bash $startup 2>/dev/null
            [ ! -L ours/node_modules/stale ] || { echo "a stale link of this repository stayed" >&2; exit 1; }
            [ "$(readlink ours/node_modules/foreign)" = $foreign ] || { echo "a link to another store path was removed" >&2; exit 1; }
            [ -L ours/node_modules/vitest ] || { echo "no link for vitest" >&2; exit 1; }
            touch $out
          '';
    };
}
