# Each language as an npm package, `@paidia/lang-<id>' (docs/plan.md L74, docs/npm.md; the
# framework's D88, D104), for a site without Nix and for a CDN that mirrors npm:
#
#   packages.npm-<id>        the package's directory, by the framework's `lib.mkLanguageNpm', with what
#                            npm/package.ts adds to it. `npm-<id>.tarball' is what is published of it:
#                            `npm pack', whose archive is the same for the same files.
#   packages.npm-packages    all of them, `<id>/' each
#   packages.npm-tarballs    all archives, and INTEGRITY: the sha512 of each as npm shows it for a
#                            published version (`npm view <name>@<version> dist.integrity')
#   checks.npm               npm/check.ts: every archive is installed into an empty project, with the
#                            framework, by npm alone; each holds the licences and notices of what is in
#                            its files (npm/licences.ts) and is as large as
#                            npm/sizes.json says; `paidia site' takes them all, and one runs in Chromium
#
# `rocq-server' and `lean' run on a remote only and have none. A package's version is that of its row in
# npm/releases.json, which the dev shell's `npm-release' writes; before the first release it is 1.0.0.
# Nothing here publishes: a tag does (.github/workflows/release.yml), and it is the author's to push.
# `npm-staged' then compares what waits on npm for approval, and the draft on GitHub, with what is built
# here.
{
  cp,
  inputs,
  lib,
  packageIds,
  ...
}:
let
  framework = (lib.importJSON "${inputs.paidia}/package.json").paidia.version;
  rows = lib.importJSON ../../npm/releases.json;

  # The directory of a package whose id is not its name.
  directories = {
    c = "cc";
    cpp = "cc";
    css = "html";
    riscv = "mars";
    mips = "mars";
    openqasm = "qdk";
    qsharp = "qdk";
    x86-64-gas = "x86-64";
    linear-logic = "logic";
    modal-logic = "logic";
    lambda = "logic";
    calculus = "logic";
  };
  directoryOf =
    id:
    let
      directory = "languages/${directories.${id} or id}";
    in
    assert lib.assertMsg (builtins.pathExists (
      ../.. + "/${directory}"
    )) "modules/dev/npm.nix: ${id} has no ${directory}: name its directory in `directories'";
    directory;

  writer = lib.fileset.toSource {
    root = ../..;
    fileset = lib.fileset.unions [
      ../../npm/package.ts
      ../../LICENSE-MIT
      ../../LICENSE-APACHE
    ];
  };
in
{
  perSystem =
    { config, pkgs, ... }:
    let
      npmOf =
        id:
        let
          facts = {
            inherit id framework;
            directory = directoryOf id;
          }
          // lib.optionalAttrs (rows ? ${id}) { row = rows.${id}; };
          package =
            (cp.mkLanguageNpm pkgs {
              package = config.packages.${id};
              name = "@paidia/lang-${id}";
              version = rows.${id}.version or "1.0.0";
            }).overrideAttrs
              (old: {
                buildCommand = ''
                  ${old.buildCommand}
                  node ${writer}/npm/package.ts $out ${lib.escapeShellArg (builtins.toJSON facts)}
                '';
                passthru = (old.passthru or { }) // {
                  tarball = pkgs.runCommand "npm-${id}-tarball" { nativeBuildInputs = [ config.nodejs ]; } ''
                    mkdir $out
                    HOME=$TMPDIR npm pack ${package} --pack-destination $out --ignore-scripts --silent
                  '';
                };
              });
        in
        package;

      npm = lib.genAttrs packageIds npmOf;
    in
    {
      packages = lib.mapAttrs' (id: lib.nameValuePair "npm-${id}") npm // {
        npm-packages = pkgs.linkFarm "npm-packages" npm;

        npm-tarballs = pkgs.runCommand "npm-tarballs" { } ''
          mkdir $out
          ln -s ${lib.concatMapStringsSep " " (one: "${one.tarball}/*.tgz") (lib.attrValues npm)} $out/
          cd $out
          for file in *.tgz; do
            echo "sha512-$(sha512sum "$file" | cut -d ' ' -f 1 | ${pkgs.unixtools.xxd}/bin/xxd -r -p | base64 -w 0)  $file"
          done > INTEGRITY
        '';
      };

      checks.npm = config.npmTask {
        name = "npm";
        full = true;
        files = [ ../../npm ];
        env = config.playwrightEnv;
        script = ''
          export HOME=$TMPDIR
          node npm/check.ts ${config.packages.npm-packages} ${config.packages.npm-tarballs}
        '';
      };

      devshells.default.commands = [
        {
          category = "maintain";
          name = "npm-release";
          help = "write npm/releases.json for a release of the npm packages: npm-release npm-<date> [<id>[=patch|minor|major]…]";
          command = ''
            cd "$PRJ_ROOT"
            packages=$(nix build --no-link --print-out-paths .#npm-packages)
            exec env PAIDIA_VERSION=${framework} node npm/release.ts prepare "$packages" "$@"
          '';
        }
        {
          category = "maintain";
          name = "npm-staged";
          help = "compare the versions staged on npm for a release, and its draft on GitHub, with what is built here, before approving and publishing them: npm-staged npm-<date>";
          command = ''
            cd "$PRJ_ROOT"
            archives=$(nix build --no-link --print-out-paths .#npm-tarballs)
            exec node npm/release.ts staged "$archives" "$@"
          '';
        }
      ];
    };
}
