# The Haskell language package (languages/haskell, the framework's docs/plan.md D15, D26, D58):
#
#   packages.haskell          the package directory: manifest.json, the worker,
#                             GHC 9.14 as WebAssembly (the GHC API, its
#                             libraries and interface files), the driver
#                             module, the grammar with its licence, the
#                             licence notes and the examples.
#                             `engines.haskell pkgs { libraries }'.
#   engines.haskell pkgs { id ? ; name ? ; aliases ? ; libraries ? ; sources ? { }; language ? "GHC2024"; extensions ? [ ]; fileName ? "Main.hs" }
#                             the package with packages of your own to import,
#                             as names or as a function of
#                             `pkgs.haskellPackages': `[ "lens" ]' or
#                             `hs: [ hs.lens hs.optics ]'. An entry is also a
#                             package from any source (`hs.callCabal2nix "x"
#                             ./x { }', a flake input's) or a local cabal
#                             package, `{ name, src, dependencies ? [ ] }'
#                             (_haskell/closure.nix); `sources' names local
#                             cabal packages, `{ my-pkg = ./my-pkg; }', each a
#                             directory holding `my-pkg.cabal'. Each is built,
#                             with its dependencies, at the version and from
#                             the source nixpkgs has, by the compiler below
#                             (_haskell/packages.nix). `fileName' is what
#                             GHC's messages call the document: a `.hs' or
#                             `.lhs' file without a directory. The package's
#                             `passthru.native = { ghc; flags; fileName; }' is
#                             what a native check needs to compile as the page
#                             does: the compiler, `-X' flags and file name.
#   packages.haskell-ghc      the native GHC nearest to the one the page runs, the
#                             newest release of its branch, for a site's own checks
#   packages.haskell-workers  worker.js and ghc.mjs, bundled
#   packages.haskell-grammar  the TextMate grammar of haskell/language-haskell, whose
#                             newer syntax Shiki's does not know, from its YAML as JSON,
#                             and its licence
#   checks.haskell-compile    the Compile output against that native GHC:
#                             `ghc -c -v0 -Wall', byte for byte
#   checks.haskell-local      linear-base and a local package, in a run, hover
#                             and the editor (languages/haskell/local.check.ts)
#   checks.haskell-conformance  the conformance kit on the package: diagnostics
#                             while typing, hover, completion and every example
#   checks.haskell-examples   the examples again, with the type error and other
#                             programs the kit cannot take (languages/haskell/check.ts)
#   checks.haskell-packages   a program per library in a package with `lens'
#                             and `optics' (languages/haskell/packages.check.ts)
#   checks.haskell-files      modules and texts beside the code in a run, a page's
#                             tests and the editor (languages/haskell/files.check.ts; L91)
#   checks.haskell-tests      a page's tests: their verdicts, an exception, a loop
#                             (languages/haskell/tests.check.ts; L67)
#   checks.haskell-stop       what a stopped program, or one that ended, leaves
#                             to the next (languages/haskell/stop.check.ts; L63)
#
# One worker serves `lsp' and `outputs': GHC's session is not reentrant, so
# requests queue, and a second worker would double the 255 MB of memory. Its
# policy is `eval': the linker (dyld.mjs) turns the driver's JavaScript
# imports into functions with `new Function'.
#
# Everything comes from one pinned compiler: GHC's WebAssembly backend at 9.14
# (the input ghc-wasm-meta-haskell; _haskell/toolchain.nix), a dated build of
# the branch: no release has one for WebAssembly. Its library
# directory holds the boot libraries' shared objects and interface files and
# the linker's scripts (dyld.mjs, prelude.mjs, post-link.mjs); the same
# compiler builds the driver (languages/haskell/driver: Playground.hs, GHC's
# `playground001' test with more entry points, and a line of C), and the Hackage
# packages. The rootfs (_haskell/rootfs.nix) is these, trimmed as GHC's own
# packaging script trims them.
#
# Pinned by hash: ghc-wasm-meta-haskell's commit (nix/inputs/flake.nix), the
# grammar's (BSD-3-Clause), and that of the WASI shim that dyld.mjs fetched
# from a CDN at run time (haskell-wasm/browser_wasi_shim, commit 2f86b49; MIT OR
# Apache-2.0). The shim is bundled by Vite from its source; it is not an npm
# dependency of this repository. The parts are GHC's, the boot libraries',
# wasi-libc's, libc++'s and libffi's (languages/haskell/LICENSES.md).
#
# To move to a newer compiler: move ghc-wasm-meta-haskell in nix/inputs/flake.nix, then run
# `nix flake check': the driver is rebuilt against the new `ghc' package.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  files = import ./_files.nix;
  tests = import ./_tests.nix;
  manifest = lib.importJSON ../../languages/haskell/source.json;

  mkHaskellEngine =
    pkgs:
    {
      # Names, packages, local cabal packages, or a function of
      # `pkgs.haskellPackages' giving them.
      libraries ? [ ],
      # The site's own cabal packages by name: each a directory holding
      # `<name>.cabal' (or `{ src; dependencies ? [ ]; }').
      sources ? { },
      # The default language and extensions (`[ "LambdaCase" ]`), as a cabal
      # file's default-language and default-extensions: given to every
      # compile, Run and the editor's alike (ghc-options.json). The newest
      # edition this GHC knows by default; `null` leaves GHC's own (GHC2021).
      language ? "GHC2024",
      extensions ? [ ],
      # What GHC's messages call the document, and what a native check names
      # its file (`passthru.native.fileName'): without a directory.
      fileName ? "Main.hs",
    }:
    assert lib.assertMsg (
      builtins.match "[A-Za-z0-9_.-]+\\.l?hs" fileName != null
    ) "haskell: fileName is a .hs or .lhs file without a directory, not \"${fileName}\"";
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) haskell-grammar haskell-workers;

      local =
        name: source:
        if builtins.isAttrs source && !(source ? outPath) then
          { inherit name; } // source
        else
          {
            inherit name;
            src = source;
          };
      requested =
        (if lib.isFunction libraries then libraries pkgs.haskellPackages else libraries)
        ++ lib.mapAttrsToList local sources;
      flags = map (x: "-X${x}") ((lib.optional (language != null) language) ++ extensions);
      toolchain = import ./_haskell/toolchain.nix { inherit inputs pkgs; };
      closure = import ./_haskell/closure.nix { inherit lib pkgs; } requested;
      hackage = lib.optionalAttrs (requested != [ ]) {
        hackage = import ./_haskell/packages.nix {
          inherit
            inputs
            lib
            pkgs
            toolchain
            ;
          closure = closure.packages;
          requested = closure.names;
        };
      };
      rootfs = import ./_haskell/rootfs.nix (
        {
          inherit pkgs toolchain;
          driver = ../../languages/haskell/driver;
          split = ../../languages/haskell/rootfs.ts;
        }
        // hackage
      );

      licences = import ./_haskell-licences.nix {
        inherit pkgs;
        inherit (toolchain) ghcWasm;
        name = "haskell";
        # A site's own have theirs in `licenses/'.
        hackage = { };
        sources."libc++" = "${pkgs.emscripten}/share/emscripten/system/lib/libcxx";
      };

      src = pkgs.runCommand "haskell-package-src" { } ''
        mkdir -p $out/examples
        cp -r ${rootfs}/. $out/
        cp ${haskell-workers}/{worker.js,ghc.mjs} $out/
        chmod -R u+w $out
        cp ${haskell-grammar}/* $out/
        cp ${../../languages/haskell/LICENSES.md} $out/LICENSES.md
        cp ${licences}/* $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/haskell.nix";
            parts = [
              {
                name = "GMP 6.3.0";
                licence = "LGPL-3.0-or-later";
                url = "https://gmplib.org/download/gmp/gmp-6.3.0.tar.xz";
              }
            ];
          }
        } $out/haskell.SOURCE.txt
        cp ${self.packages.${system}.haskell-shim}/LICENSE-{MIT,APACHE} $out/
        cp ${../../languages/haskell/examples}/*.{hs,expected,stdin,txt} $out/examples/
        ${lib.optionalString (hackage ? hackage) "cp -r ${hackage.hackage}/licenses $out/licenses"}
        cp ${
          pkgs.writeText "ghc-options.json" (
            builtins.toJSON {
              inherit flags fileName;
              # For the message about a module that is not there.
              libraries = closure.names;
            }
          )
        } $out/ghc-options.json
      '';
    in
    (cp.mkLanguage pkgs {
      id = "haskell";
      inherit src;
      source = manifest // {
        # The page's tests stand beside what the program prints.
        outputs = [
          (lib.head manifest.outputs)
          (tests.output 120000)
        ]
        ++ lib.tail manifest.outputs;
      };
    }).overrideAttrs
      (old: {
        # What a site's native check needs to match the page: the nearest
        # native compiler, the flags, and the file's name.
        passthru = (old.passthru or { }) // {
          native = {
            ghc = pkgs.haskell.compiler.ghc9142;
            inherit flags fileName;
          };
        };
      });
in
{
  # What flakeModules.default calls for `paidia.languages.haskell` (modules/playgrounds.nix).
  flake.engines.haskell = cp.mkEngine "haskell" mkHaskellEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      toolchain = import ./_haskell/toolchain.nix { inherit inputs pkgs; };

      grammarRev = "455c8fa1d5cb52198f177a89a2fcb82c2e7f9491";

      # What a native check of the package needs (the engine's `passthru.native').
      inherit (config.packages.haskell) native;

      # A script of languages/haskell, run by Node.js on a built package.
      nodeCheck = name: script: nodeCheckWith [ ] name script;
      nodeCheckWith =
        extraInputs: name: script:
        config.npmTask {
          inherit name script;
          full = true;
          nativeBuildInputs = extraInputs;
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name
            ) ../../languages/haskell)
            ../../languages/haskell/examples
            ../../languages/haskell/compile
          ];
        };

      # The linker's three scripts, from the compiler's library directory.
      upstream = pkgs.runCommand "ghc-linker-scripts" { nativeBuildInputs = [ toolchain.ghcWasm ]; } ''
        mkdir $out
        for f in dyld prelude post-link; do
          cp "$(wasm32-wasi-ghc --print-libdir)/$f.mjs" $out/
        done
      '';
    in
    {
      # A mirror: GHC's own host answers no program.
      toolchains.ghc = {
        source = "https://github.com/ghc/ghc";
        languages = [ "haskell" ];
        tag = "ghc-*-release";
      };
      toolchains.haskell-grammar = {
        source = "https://github.com/haskell/language-haskell";
        languages = [ "haskell" ];
        version = grammarRev;
        branch = "master";
      };

      packages = {
        haskell-shim = pkgs.fetchFromGitHub {
          owner = "haskell-wasm";
          repo = "browser_wasi_shim";
          rev = "2f86b49dce50916e2984029c535321e34b234229";
          hash = "sha256-tfq0gNw1wFMNALVAXzUg6CMRbvxNjM95bwp4Ncv4+W8=";
        };

        haskell-grammar =
          pkgs.runCommand "haskell-grammar"
            {
              nativeBuildInputs = [ pkgs.yq-go ];
              yaml = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/haskell/language-haskell/${grammarRev}/syntaxes/haskell.YAML-tmLanguage";
                hash = "sha256-imMXz1k7NSCV/uyhRkpAz8LPT/9YuB2jcGEpbN5q5dA=";
              };
              licence = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/haskell/language-haskell/${grammarRev}/LICENSE";
                hash = "sha256-RQ2t0iO+yP9etwFlvcBH6CcexlwskL/yLurFYj4zpWU=";
              };
            }
            ''
              mkdir $out
              yq -p=yaml -o=json '.' $yaml > $out/haskell.tmLanguage.json
              cp $licence $out/haskell.tmLanguage.LICENSE
            '';

        haskell-workers = config.npmTask {
          name = "haskell-workers";
          files = [
            ../../languages/haskell/check
            ../../languages/own-names.ts
            tests.shared
            ../../languages/ended.ts
            ../../languages/libraries.ts
            files.shared
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name
            ) ../../languages/haskell)
          ];
          script = ''
            node languages/haskell/build.ts ${upstream} ${config.packages.haskell-shim}/src $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        haskell = self.engines.haskell pkgs { };

        # The native GHC for a site's own checks: the newest release of the branch
        # that the page's compiler is a build of.
        haskell-ghc = pkgs.haskell.compiler.ghc9142;

        # The package with lens and optics: what `haskell-packages' checks.
        haskell-lens-optics = self.engines.haskell pkgs {
          libraries = hs: [
            hs.lens
            hs.optics
          ];
        };

        # linear-base from nixpkgs and a local package: what `haskell-local' checks.
        haskell-linear = self.engines.haskell pkgs {
          libraries = hs: [
            hs.linear-base
            {
              name = "linear-demo";
              src = ../../languages/haskell/linear-demo;
              dependencies = [ hs.linear-base ];
            }
          ];
        };
      };

      checks = {
        # The manifest names the compiler as it names itself. The Compile output
        # against the native compiler (`haskell-ghc'): `ghc -c -v0 -Wall' on each file of languages/haskell/compile
        # as `Main.hs', with the package's default language.
        haskell-compile = nodeCheckWith [ native.ghc toolchain.ghcWasm ] "check-haskell-compile" ''
          [ "GHC $(wasm32-wasi-ghc --numeric-version)" = "$(node -p 'require("${config.packages.haskell}/manifest.json").version')" ] || {
            echo "the manifest does not name GHC $(wasm32-wasi-ghc --numeric-version)" >&2; exit 1; }
          # A UTF-8 locale, as the in-browser GHC has: the quotes and bullets are Unicode.
          export LC_ALL=C.UTF-8
          mkdir expected
          for f in languages/haskell/compile/*.hs; do
            n=$(basename $f .hs)
            mkdir work-$n
            cp $f work-$n/${native.fileName}
            (cd work-$n && ghc -c -v0 -Wall ${lib.escapeShellArgs native.flags} ${native.fileName} 2> ../expected/$n.expected || true)
          done
          node languages/haskell/compile.check.ts ${config.packages.haskell} expected
        '';

        haskell-local = nodeCheck "check-haskell-local" ''
          node languages/haskell/local.check.ts ${config.packages.haskell-linear}
        '';

        haskell-conformance = cp.checkLanguage pkgs config.packages.haskell {
          diagnostic.text = "main :: IO ()\nmain = putStrLn (1 + \"one\")\n";
          definition = {
            text = "main :: IO ()\nmain = print (double 2)\n\ndouble :: Int -> Int\ndouble n = 2 * n\n";
            line = 1;
            character = 16;
            target = {
              line = 4;
              character = 0;
            };
          };
          hover = {
            text = "main :: IO ()\nmain = putStrLn (show (length \"abc\"))\n";
            line = 1;
            character = 8;
            contains = "putStrLn";
          };
          completion = {
            text = "main :: IO ()\nmain = putStrL\n";
            line = 1;
            character = 14;
            label = "putStrLn";
          };
          documentContext = {
            text = "import Square (square)\n\nmain :: IO ()\nmain = print (square 3)\n";
            files = [
              {
                name = "Square.hs";
                text = "module Square where\n\nsquare :: Int -> Int\nsquare n = n * n\n";
              }
            ];
          };
          waits.text = ''
            import Control.Concurrent (threadDelay)

            main :: IO ()
            main = do
              putStrLn "one"
              threadDelay 100000
              putStrLn "two"
          '';
        };

        haskell-examples = nodeCheck "check-haskell-examples" ''
          node languages/haskell/check.ts ${config.packages.haskell} languages/haskell/examples
        '';

        haskell-packages = nodeCheck "check-haskell-packages" ''
          node languages/haskell/packages.check.ts ${config.packages.haskell-lens-optics}
        '';

        haskell-files = files.check config {
          id = "haskell";
          package = config.packages.haskell;
        };

        haskell-tests = tests.check config {
          id = "haskell";
          package = config.packages.haskell;
        };

        haskell-stop = nodeCheck "check-haskell-stop" ''
          node languages/haskell/stop.check.ts ${config.packages.haskell}
        '';
      };
    };
}
