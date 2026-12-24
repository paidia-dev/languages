# The packages that run on a remote, checked through one (docs/plan.md L23, L46): the framework's
# `paidia-remote' (its package `remote') over the package's engine, on loopback, with the jail that
# contains nothing. It is started as a program (tests/remote.ts):
# the server is AGPL-3.0-or-later, and nothing here takes it as a library. The framework builds it
# for Linux: elsewhere the checks that need it are not there, and the browser tests skip its packages.
#
#   config.remotePackages    the packages with no browser variant: a module adds its own. They are
#                            in no site here (its host runs no server), but the browser tests
#                            serve them (e2e.nix) and run them through the remote.
#   packages.remote-engines  their engines, as a remote takes them (`cp.mkRemoteEngines')
#   config.remoteTask        `{ package, … }' to an `npmTask' whose script may start a remote over
#                            that package (`startRemote' of tests/remote.ts)
{ inputs, cp, ... }:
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
      env =
        packages:
        lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          PAIDIA_REMOTE = "${inputs.paidia.packages.${system}.remote}/bin/paidia-remote";
          PAIDIA_ENGINES = "${cp.mkRemoteEngines pkgs packages}";
        };
    in
    {
      options = {
        remotePackages = lib.mkOption {
          type = lib.types.listOf lib.types.package;
          default = [ ];
          description = "Language packages that run only on a remote: the browser tests' alone.";
        };

        remoteEnv = lib.mkOption {
          type = lib.types.functionTo (lib.types.attrsOf lib.types.str);
          readOnly = true;
          default = env;
          defaultText = lib.literalMD "see `modules/dev/remote.nix`";
          description = "The variables `startRemote` (tests/remote.ts) reads, for a list of packages.";
        };

        remoteTask = lib.mkOption {
          type = lib.types.functionTo lib.types.package;
          readOnly = true;
          default =
            { package, ... }@args:
            config.npmTask (
              removeAttrs args [ "package" ]
              // {
                full = true;
                files = (args.files or [ ]) ++ [ ../../tests/remote.ts ];
                env = env [ package ] // (args.env or { });
              }
            );
          defaultText = lib.literalMD "see `modules/dev/remote.nix`";
          description = "`npmTask` (all of node_modules) with a remote over the built language `package`.";
        };
      };

      config.packages.remote-engines = cp.mkRemoteEngines pkgs config.remotePackages;
    };
}
