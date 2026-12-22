# node_modules, built by nix from package-lock.json, and the machinery every
# other module uses to run an npm script against it.
#
# npm resolves; nix installs. `npm install <pkg>' only rewrites package.json
# and package-lock.json (.npmrc sets package-lock-only), and nixpkgs'
# importNpmLock fetches every locked package by the integrity hash already in
# the lock -- so there is no npmDepsHash to keep in step, and a lock change
# is the whole of a dependency change. The devshell links the result into
# ./node_modules (devshell.nix); direnv rebuilds it when the lock moves.
#
# The framework is three npm packages of the lock (`@paidia/core',
# `@paidia/protocol' and `@paidia/worker', each a `file:'
# link), which nix installs from the framework flake: the language sources
# import `@paidia/worker' and `/protocol', a check imports
# `@paidia/core/conformance'. Two node_modules differ only in those
# packages (the framework's D77, D82, D148):
#   packages.node-modules          all three (`lib.npmOverrides'): the
#                                  conformance kit, the `paidia' command,
#                                  the UI; for the checks, the tests, the site
#                                  and the dev shell
#   packages.node-modules-workers  the two scoped packages
#                                  (`lib.npmWorkerOverrides') and what the
#                                  root's own dependencies need, Shiki's
#                                  three packages among them (package.json:
#                                  `assemble' compiles a grammar with them,
#                                  the framework's D121): what a build
#                                  that makes part of a package imports. A
#                                  framework change to anything else leaves
#                                  those derivations, and so every package,
#                                  as it was, and its binary-cache entry.
# `npmTask' uses the second unless it is given `full = true'.
#
# Packages for another platform are dropped before fetching. The lock lists
# every prebuilt binary of esbuild, rolldown, lightningcss, Tailwind's oxide
# and sharp -- some 70 optional packages for win32, freebsd, musl, s390x, ...
# -- and importNpmLock would otherwise download all of them, several hundred
# megabytes, for npm to skip at install time. Without `resolved' an entry is
# not fetched, and npm skips an optional package for another platform without
# needing it.
#
# `nodejs' is a per-system option so the builds, the checks and the devshell
# run one Node.js; `npmTask' runs an npm command over some of the project's
# files in the sandbox with node_modules linked in, the shape shared by every
# build and check that needs Node.js. `fileSets' names those files by who
# reads them: each derivation copies only what it reads, so a change reruns
# only the derivations that read it.
{ cp, ... }:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      inherit (pkgs.stdenv) hostPlatform;

      package = lib.importJSON ../package.json;
      lock = lib.importJSON ../package-lock.json;

      # npm's names for this platform, as package-lock.json's os/cpu/libc
      # fields spell them.
      npmPlatform = {
        os =
          {
            linux = "linux";
            darwin = "darwin";
          }
          .${hostPlatform.parsed.kernel.name};
        cpu =
          {
            x86_64 = "x64";
            aarch64 = "arm64";
          }
          .${hostPlatform.parsed.cpu.name};
        libc = if hostPlatform.isMusl then "musl" else "glibc";
      };

      # npm's rule for one field: a `!name' entry excludes, and a list with any
      # positive entries admits only those.
      admits =
        field: module:
        let
          spec = module.${field} or [ ];
          value = npmPlatform.${field};
          denied = map (lib.removePrefix "!") (builtins.filter (lib.hasPrefix "!") spec);
          allowed = builtins.filter (e: !lib.hasPrefix "!" e) spec;
        in
        !(builtins.elem value denied) && (allowed == [ ] || builtins.elem value allowed);

      foreign =
        module:
        (module.optional or false)
        && !(builtins.all (field: admits field module) [
          "os"
          "cpu"
          "libc"
        ]);

      # A lock without the packages for another platform.
      forPlatform =
        lock:
        lock
        // {
          packages = lib.mapAttrs (
            _: module:
            if foreign module then
              removeAttrs module [
                "resolved"
                "integrity"
              ]
            else
              module
          ) lock.packages;
        };
      packageLock = forPlatform lock;

      # The lock and package.json without the named packages (`file:' links
      # that only the full node_modules overrides) and without what only they
      # need: the packages reachable from the remaining root dependencies. A
      # change to the core's dependencies then leaves the narrow node_modules,
      # and every package built in it, as it was.
      without =
        names: package: lock:
        let
          dropped = map (name: "node_modules/${name}") names;
          root = lock.packages."";
          rootDeps = lib.attrNames (
            removeAttrs (
              (root.dependencies or { }) // (root.devDependencies or { }) // (root.optionalDependencies or { })
            ) names
          );
          # npm's resolution: the nearest node_modules/<dep> up from the importer.
          resolve =
            from: dep:
            let
              nested = "${from}/node_modules/${dep}";
              up = lib.removeSuffix "/" (lib.removeSuffix "node_modules" (dirOf from));
            in
            if from != "" && lock.packages ? ${nested} then
              nested
            else if from == "" || !(lib.hasInfix "node_modules/" from) then
              if lock.packages ? "node_modules/${dep}" then "node_modules/${dep}" else null
            else
              resolve up dep;
          edges =
            path:
            let
              m = lock.packages.${path};
              deps = lib.attrNames (
                (m.dependencies or { }) // (m.optionalDependencies or { }) // (m.peerDependencies or { })
              );
            in
            builtins.filter (p: p != null && !builtins.elem p dropped) (map (resolve path) deps);
          reachable = map (x: x.key) (
            builtins.genericClosure {
              startSet = map (d: { key = "node_modules/${d}"; }) rootDeps;
              operator = x: map (key: { inherit key; }) (edges x.key);
            }
          );
          keep = lib.listToAttrs (map (k: lib.nameValuePair k true) ([ "" ] ++ reachable));
          dropDep = attrs: removeAttrs attrs names;
        in
        {
          package = package // {
            devDependencies = dropDep (package.devDependencies or { });
            dependencies = dropDep (package.dependencies or { });
          };
          lock = lock // {
            packages = lib.filterAttrs (k: _: keep ? ${k}) lock.packages // {
              "" = root // {
                devDependencies = dropDep (root.devDependencies or { });
                dependencies = dropDep (root.dependencies or { });
              };
            };
          };
        };
      # Every framework package but the protocol and the worker library, which
      # `lib.npmWorkerOverrides' alone installs (the framework's D77, D148).
      frameworkOnly = builtins.filter (
        name: lib.hasPrefix "@paidia/" name && name != "@paidia/protocol" && name != "@paidia/worker"
      ) (lib.attrNames ((package.dependencies or { }) // (package.devDependencies or { })));
      workers = without frameworkOnly package packageLock;

      # buildNodeModules takes no packageSourceOverrides: its npmDeps is
      # replaced by an importNpmLock that has them.
      nodeModules =
        {
          package,
          packageLock,
        }:
        overrides:
        pkgs.importNpmLock.buildNodeModules {
          inherit package packageLock;
          inherit (config) nodejs;
          derivationArgs = {
            npmDeps = pkgs.importNpmLock {
              inherit package packageLock;
              inherit (overrides) packageSourceOverrides;
            };
            inherit (overrides) env;
            # npm's note of what it installed names the store path of each archive: with
            # it, who downloads node_modules downloads the archives as well.
            postInstall = "rm $out/node_modules/.package-lock.json";
          };
        };

      # The files each derivation reads, so that a change reruns only what
      # reads it (nix.dev, "Working with local files").
      fileSets = rec {
        # What every npm script reads besides its own files.
        npm = lib.fileset.unions [
          ../package.json
          ../package-lock.json
          ../tsconfig.json
        ];
        sources = npm;
      };
    in
    {
      options = {
        nodejs = lib.mkOption {
          type = lib.types.package;
          default = pkgs.nodejs_24;
          defaultText = lib.literalExpression "pkgs.nodejs_24";
          description = "The Node.js that installs node_modules and runs every npm script.";
        };

        fileSets = lib.mkOption {
          type = lib.types.lazyAttrsOf lib.types.raw;
          readOnly = true;
          default = fileSets;
          defaultText = lib.literalMD "the file sets of `modules/node-modules.nix`";
          description = ''
            The repository's files by who reads them, as `lib.fileset` values:
            `npm` and `sources`.
          '';
        };

        npmLockForPlatform = lib.mkOption {
          type = lib.types.functionTo lib.types.raw;
          readOnly = true;
          default = forPlatform;
          defaultText = lib.literalMD "the filter of `modules/node-modules.nix`";
          description = "A parsed package-lock.json without its packages for another platform.";
        };

        npmTask = lib.mkOption {
          type = lib.types.functionTo lib.types.package;
          readOnly = true;
          description = ''
            `{ name, script, sources ? fileSets.sources, files ? [ ], installPhase ? "touch $out", nativeBuildInputs ? [ ], env ? { }, passthru ? { }, full ? false }`
            to a derivation that runs `script` in a copy of `sources` plus `files` (paths or
            filesets), with node_modules linked from `packages.node-modules-workers`
            (`@paidia/protocol`, `/worker` and Shiki's `core', `engine-javascript` and
            `primitive`, which `cp.mkLanguage' compiles grammars with) or, with `full`, from
            `packages.node-modules` (all of it: the conformance kit, `@paidia/core`).
          '';
        };
      };

      config = {
        packages.node-modules = nodeModules { inherit package packageLock; } (cp.npmOverrides pkgs);
        packages.node-modules-workers = nodeModules {
          inherit (workers) package;
          packageLock = workers.lock;
        } (cp.npmWorkerOverrides pkgs);

        npmTask =
          {
            name,
            script,
            sources ? fileSets.sources,
            files ? [ ],
            installPhase ? "touch $out",
            nativeBuildInputs ? [ ],
            env ? { },
            passthru ? { },
            full ? false,
          }:
          pkgs.stdenvNoCC.mkDerivation {
            pname = "${package.name}-${name}";
            inherit (package) version;
            inherit passthru;
            src = lib.fileset.toSource {
              root = ../.;
              fileset = lib.fileset.unions ([ sources ] ++ files);
            };

            # importNpmLock's hook links each entry of node_modules from the
            # store into a real ./node_modules, which Vite and Astro can then
            # write their caches into.
            nativeBuildInputs = [
              config.nodejs
              pkgs.importNpmLock.hooks.linkNodeModulesHook
            ]
            ++ nativeBuildInputs;
            npmDeps = if full then config.packages.node-modules else config.packages.node-modules-workers;

            env = {
              ASTRO_TELEMETRY_DISABLED = "1";
            }
            // env;

            buildPhase = ''
              runHook preBuild
              ${script}
              runHook postBuild
            '';

            installPhase = ''
              runHook preInstall
              ${installPhase}
              runHook postInstall
            '';
          };
      };
    };
}
