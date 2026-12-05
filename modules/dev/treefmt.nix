# One formatter per file type, all behind `nix fmt' and the `treefmt' flake
# check treefmt-nix adds by itself: Biome for TypeScript, JSON and CSS (and
# .astro, below), nixfmt for Nix.
#
# Biome reads biome.json from the tree's root, as `biome lint' (checks.nix)
# and an editor do, so the formatter cannot drift from them. Not through
# the module's `settings': it hands Biome a copy in the store with
# --config-path, and Biome 2.6 leaves that copy's language options off for
# the project's files (`css.parser.tailwindDirectives': global.css's @theme
# no longer parsed; found 2026-11-16), so the options below replace the
# module's. Its HTML support is on (html.experimentalFullSupportEnabled,
# so it parses and lints .astro files; its HTML formatter
# stays off (html.formatter.enabled's default), which proved unsafe
# with Astro's HTML whitespace (Biome 2.5): it formats the frontmatter
# alone. `format', not the module's default `check': under `nix fmt' a
# linter reports rather than rewrites.
#
# Not formatted: Markdown (prose), package-lock.json (npm's), Python (the
# hooks and check scripts, which nothing here formats yet).
{ inputs, ... }:
{
  imports = [ inputs.treefmt-nix.flakeModule ];

  perSystem =
    { config, lib, ... }:
    {
      treefmt = {
        # The check formats a copy of the files a formatter reads, not the
        # whole flake, so a note or a doc does not rerun it.
        projectRoot = lib.fileset.toSource {
          root = ../../.;
          fileset = lib.fileset.difference (lib.fileset.fileFilter (
            f:
            lib.any f.hasExt [
              "nix"
              "ts"
              "js"
              "mjs"
              "json"
              "jsonc"
              "css"
              "astro"
            ]
          ) ../../.) ../../package-lock.json;
        };

        programs = {
          nixfmt.enable = true;

          biome = {
            enable = true;
            # The whole list: setting `includes' replaces the module's default.
            includes = [
              "*.ts"
              "*.js"
              "*.mjs"
              "*.json"
              "*.jsonc"
              "*.css"
              "*.astro"
            ];
          };
        };

        # The module's arguments without its --config-path (above).
        settings.formatter.biome.options = lib.mkForce [
          "format"
          "--write"
          "--no-errors-on-unmatched"
        ];

        settings.global.excludes = [
          ".direnv/**"
          "result*"
          "node_modules/**"
          "dist/**"
          "dist-*/**"
          ".astro/**"
          ".cache/**"
          "languages/*/vendor/**"
          "playwright-report/**"
          "test-results/**"
          "package-lock.json"
          "site/.playgrounds/**"
          ".playgrounds/**"
          ".playgrounds-protocol/**"
          ".playgrounds-worker/**"
          "site/.playgrounds-protocol/**"
          "site/.playgrounds-worker/**"
        ];
      };

      # treefmt on the shell's PATH, configured exactly as `nix fmt' is: the
      # Claude Code hook formats one file with it (`treefmt FILE').
      devshells.default.devshell.packages = [ config.treefmt.build.wrapper ];
    };
}
