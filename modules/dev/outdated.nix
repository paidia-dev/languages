# `outdated', a command of the dev shell: for each toolchain that a package is built from, the
# version here, the newest one, and where that was asked (languages/outdated.ts). It changes
# nothing: moving a version is a decision, and most need the package's patches looked at.
#
# `toolchains' is what it reads. Each language's module names its own there, beside the version:
# often the source alone, as the version is the manifest's. The tools that only build a package
# (Rust for a crate, Emscripten, the C library) are not in it: they move with the locks.
#
#   packages.toolchains   `toolchains' as a file. The command builds it when it runs: the dev shell
#                         reads no manifest, so a slip in one leaves the shell whole, and the
#                         versions are those of the tree as it is
#   checks.outdated       every package has a toolchain with a source, or with the reason for none
{ packageIds, ... }:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      # With those on a remote only.
      languageIds = packageIds ++ [
        "lean"
        "rocq-server"
      ];
      # `sourceJson': what the framework's `mkLanguage' writes the manifest from.
      versionOf =
        id:
        (builtins.fromJSON (builtins.unsafeDiscardStringContext config.packages.${id}.sourceJson)).version;
      without = lib.subtractLists (lib.concatMap (t: t.languages) (
        lib.attrValues (lib.filterAttrs (_: t: t.source != null || t.reason != null) config.toolchains)
      )) languageIds;
    in
    {
      options.toolchains = lib.mkOption {
        description = "The toolchains that the language packages are built from, for the command `outdated`.";
        default = { };
        type = lib.types.attrsOf (
          lib.types.submodule (
            { name, ... }@toolchain:
            {
              options = {
                languages = lib.mkOption {
                  type = lib.types.nonEmptyListOf (lib.types.enum languageIds);
                  default = [ name ];
                  description = "The ids of the packages built from it.";
                };
                version = lib.mkOption {
                  type = lib.types.str;
                  default = versionOf (lib.head toolchain.config.languages);
                  defaultText = "the version in the manifest of its first language";
                  description = "The version here, or the commit where `branch` names one.";
                };
                source = lib.mkOption {
                  type = lib.types.nullOr lib.types.str;
                  default = null;
                  description = "The address of a Git repository; with a slash at its end, of a page that links to the releases; `npm:<package>` or `crate:<name>`.";
                };
                tag = lib.mkOption {
                  type = lib.types.str;
                  default = "v*";
                  description = "A release's tag or link, with `*` for its version.";
                };
                branch = lib.mkOption {
                  type = lib.types.nullOr lib.types.str;
                  default = null;
                  description = "The branch whose newest commit counts, for a toolchain that takes no release.";
                };
                reason = lib.mkOption {
                  type = lib.types.nullOr lib.types.str;
                  default = null;
                  description = "Why it has no source.";
                };
              };
            }
          )
        );
      };

      config = {
        devshells.default.commands = [
          {
            category = "maintain";
            name = "outdated";
            help = "For each toolchain, or those of the languages named: the version here, the newest one and where that was asked; it changes nothing";
            command = ''
              cd "$PRJ_ROOT"
              list=$(nix build --no-link --print-out-paths .#toolchains)
              exec ${lib.getExe config.nodejs} languages/outdated.ts "$list" "$@"
            '';
          }
        ];

        packages.toolchains = pkgs.writeText "toolchains.json" (
          builtins.unsafeDiscardStringContext (builtins.toJSON config.toolchains)
        );

        checks.outdated = pkgs.runCommand "check-outdated" { inherit without; } ''
          for id in $without; do
            echo "$id: no entry of \`toolchains' has a source for it, or the reason for none" >&2
          done
          [ -z "$without" ] && touch $out
        '';
      };
    };
}
