# The Koka language package (languages/koka, the framework's docs/plan.md D7, D8):
#
#   packages.koka            the package directory: manifest.json, the workers,
#                            Koka's compiler and language server for
#                            WebAssembly, the precompiled standard library,
#                            Koka's TextMate grammar with its licence, and the
#                            examples. `engines.koka pkgs { }` with no sources.
#   packages.koka-compiler   koka.wasm, GHC's WebAssembly backend's build of the
#                            compiler (_koka/compiler.nix)
#   packages.koka-lsp        koka-lsp.wasm and jsffi.mjs, the language server as
#                            a reactor (_koka/lsp.nix)
#   packages.koka-licences   the licence texts of what the two link (_haskell-licences.nix)
#   packages.koka-workers    compiler.js and lsp.js, the two workers bundled
#   engines.koka pkgs { id ? ; name ? ; aliases ? ; sources ? { }; onReject ? "fail"; }
#                            the package with Koka modules of your own to
#                            import. `sources' maps a name to a file, the
#                            module of that name (`{ "my/lib" = ./lib.kk; }'
#                            for `import my/lib'), or to a directory, whose
#                            modules are named by their paths below it
#                            (`{ my = ./my; }': `my/a' from `./my/a.kk'), the
#                            root module `my' being `./my.kk' beside it
#                            (_module-sources.nix). They are precompiled with
#                            the standard library, so a run compiles only the
#                            program. A module the compiler rejects stops the
#                            build, naming it (`onReject = "fail"'); with
#                            `"skip"' it is left out, named in the build log,
#                            and the rest are compiled again (a module that
#                            imports a skipped one is skipped too).
#   checks.koka-sources      `sources' with `onReject = "skip"' on a module the
#                            compiler rejects and one that imports it
#                            (languages/koka/fixtures)
#   checks.koka-conformance  the conformance kit on the package: a diagnostic,
#                            hover and completion, every example, cancellation
#   checks.koka-examples     the examples again, with the type error and other
#                            programs the kit cannot take, the `compile` output,
#                            the language server's warnings, and the programs of
#                            languages/koka/verdicts against native Koka's
#                            verdicts, and a package with a module of its own
#                            that keeps state (languages/koka/check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   compiler  serves `run` and `compile`. `run` compiles the document to
#             JavaScript with Koka's compiler and runs it by importing blob:
#             URLs, which the frame's `script-src blob:' allows, so the package
#             needs policy `wasm', not `eval'. Its output is `text/x-ansi' for
#             the program's text and a diagnostics item for the compiler's
#             errors and warnings (`fip' among them; status `error' for an
#             error). `compile' (on demand) returns the compiler's messages as
#             text, unchanged, without running anything.
#   lsp       serves the language features. Koka's own server, rebuilt as a
#             reactor: it blocks on nothing, so it needs no SharedArrayBuffer
#             and no cross-origin isolation (D7).
#
# Pinned: Koka's `dev' branch at the commit of the koka-dev input, and
# ghc-wasm-meta at the commit Koka's workflow pins (both in flake.nix). No Koka
# release has the in-browser compiler (3.2.9 is the newest).
#
# The grammar is Koka's own (support/vscode), copied from the source with its
# licence (Apache-2.0). The WASI implementation the workers run on is
# browser_wasi_shim (MIT OR Apache-2.0), fetched by hash and bundled into the
# workers; it is not an npm dependency of this repository, and
# languages/koka/shim.d.ts declares the part of it the workers use.
#
# Koka's JavaScript backend on this commit gets some programs wrong: a self
# tail call assigns a parameter and then reads it to compute another (`a = b;
# b = a'), which prints a wrong answer or fails with "Cannot read properties of
# null" (the lens libraries' optics). `run' finds it in the generated code and
# refuses (languages/koka/jsbugs.ts, the framework's docs/plan.md D59). An exception of a
# `trees' program that escapes the handler that should catch it is not
# reproduced. The examples avoid such programs.
#
# The compiler is patched (_koka/playground.patch) to stay for the next program,
# as a reactor, and to print its warnings when the build succeeds, which it
# dropped. It and the language server count columns alike (_koka/columns.patch),
# so that both read the same layout. The library is patched (_koka/library.patch)
# so that `trace' writes to stderr, a line of its own, that no message holds the
# frames of generated files, that a file, a directory and a process say that
# a playground has none, that `readline' takes the next line from `prompt', the
# browser's own function for one, which the worker gives the program, and that
# std/num/random finds the browser's random numbers in a worker too.
#
# To move to a newer commit of Koka: change koka-dev's rev in flake.nix and
# `nix flake lock', adjust _koka/hackage.nix to what its koka.cabal needs (the
# solve is redone outside the sandbox: copy Koka's source and the lsp fork's
# lsp/ and lsp-types/ to a scratch folder, write a cabal.project naming the
# three, `constraints: lsp -websockets' and ghc-wasm-meta's
# cabal.project.local, then `cabal update' and `cabal build --dry-run
# exe:koka-lsp-wasm --with-compiler=wasm32-wasi-ghc …'; the plan lists each
# package, and `nix store prefetch-file' gives the hashes), check that
# _koka/reactor.patch still applies, and run `nix flake check'. Moving
# ghc-wasm-meta follows Koka's workflow (GHC_WASM_META_COMMIT).
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  kokaSupport = "${inputs.koka-dev}/support/vscode/koka.language-koka";
  short = builtins.substring 0 7 inputs.koka-dev.rev;
  engineVersion = "3.3.0 (dev ${short})";
  source = lib.importJSON ../../languages/koka/source.json // {
    version = "3.3.0-dev-${short}";
  };

  # What stdlib.ts reads.
  stdlibSources = lib.fileset.toSource {
    root = ../..;
    fileset = lib.fileset.unions (
      map (f: ../../languages/koka + "/${f}") [
        "engine.ts"
        "jsbugs.ts"
        "messages.ts"
        "reject.ts"
        "stdlib.ts"
      ]
      ++ [ ../../languages/timers.ts ]
    );
  };

  mkKokaEngine =
    pkgs:
    {
      sources ? { },
      onReject ? "fail",
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        koka-compiler
        koka-licences
        koka-lsp
        koka-workers
        ;
      modulesDir = pkgs.linkFarm "koka-modules" (
        lib.mapAttrsToList (name: path: {
          name = "${name}.kk";
          inherit path;
        }) (import ./_module-sources.nix { inherit lib; } "kk" sources)
      );

      # The standard library and the modules, as sources and precompiled, by
      # the compiler itself.
      stdlib = pkgs.runCommand "koka-stdlib" { nativeBuildInputs = [ pkgs.nodejs_26 ]; } ''
        cp -r ${stdlibSources} work
        chmod -R u+w work
        mkdir -p work/languages/koka/node_modules/@bjorn3
        ln -s ${
          self.packages.${system}.koka-shim
        } work/languages/koka/node_modules/@bjorn3/browser_wasi_shim
        cp -r ${inputs.koka-dev}/lib lib
        chmod -R u+w lib
        patch -p1 < ${./_koka/library.patch}
        node work/languages/koka/stdlib.ts ${koka-compiler}/koka.wasm lib \
          ${modulesDir} ${lib.escapeShellArg engineVersion} $out ${onReject}
      '';

      src = pkgs.runCommand "koka-package-src" { } ''
        mkdir -p $out/examples
        cp ${koka-workers}/{compiler,lsp}.js $out/
        cp ${koka-compiler}/koka.wasm $out/
        cp ${koka-lsp}/koka-lsp.wasm $out/
        # The worker is a classic script: the glue, an ES module that exports a
        # function, defines `globalThis.kokaJsffi' instead, for `importScripts'.
        sed 's/^export default /globalThis.kokaJsffi = /' ${koka-lsp}/jsffi.mjs > $out/jsffi.js
        grep -q '^globalThis.kokaJsffi = ' $out/jsffi.js
        cp ${stdlib} $out/stdlib.json
        cp ${kokaSupport}/syntaxes/koka.json $out/koka.tmLanguage.json
        cp ${kokaSupport}/LICENSE.md $out/koka.tmLanguage.LICENSE.md
        cp ${self.packages.${system}.koka-shim}/LICENSE-MIT $out/browser_wasi_shim.LICENSE-MIT
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/_koka/lsp.nix";
            parts = [
              {
                name = "Koka ${source.version}";
                licence = "Apache-2.0";
                url = "https://github.com/koka-lang/koka/tree/${inputs.koka-dev.rev}";
              }
              {
                name = "Each package of Hackage that THIRD-PARTY-NOTICES names";
                licence = "its licence there, and co-log-core the MPL-2.0";
                url = "https://hackage.haskell.org/package/<name>-<version>";
              }
              {
                name = "GMP 6.3.0";
                licence = "LGPL-3.0-or-later";
                url = "https://gmplib.org/download/gmp/gmp-6.3.0.tar.xz";
              }
            ];
          }
        } $out/koka.SOURCE.txt
        cp ${koka-licences}/* $out/
        cp ${../../languages/koka/examples}/*.{kk,stdin,expected} $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "koka";
      inherit src source;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.koka` (modules/playgrounds.nix).
  flake.engines.koka = cp.mkEngine "koka" mkKokaEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      toolchain = import ./_koka/toolchain.nix { inherit inputs lib pkgs; };

      # browser_wasi_shim: its sources as published, for the bundler and Node.js
      # to resolve as a node_modules package (languages/koka/shim.d.ts types it).
      shim = pkgs.runCommand "browser_wasi_shim-0.4.2" {
        src = pkgs.fetchurl {
          url = "https://registry.npmjs.org/@bjorn3/browser_wasi_shim/-/browser_wasi_shim-0.4.2.tgz";
          hash = "sha512-/iHkCVUG3VbcbmEHn5iIUpIrh7a7WPiwZ3sHy4HZKZzBdSadwdddYDZAII2zBvQYV0Lfi8naZngPCN7WPHI/hA==";
        };
      } "mkdir $out && tar xzf $src --strip-components=1 -C $out";

      linkShim = ''
        mkdir -p languages/koka/node_modules/@bjorn3
        ln -s ${shim} languages/koka/node_modules/@bjorn3/browser_wasi_shim
      '';

      koka = self.engines.koka pkgs { };
      # A package with a module that keeps state.
      withState = self.engines.koka pkgs { sources.state = ../../languages/koka/fixtures/state.kk; };
    in
    {
      toolchains.koka = {
        source = "https://github.com/koka-lang/koka";
        version = inputs.koka-dev.rev;
        branch = "dev";
      };

      packages = {
        koka-compiler = import ./_koka/compiler.nix {
          inherit inputs pkgs toolchain;
        };
        # Beside the packages of Hackage, the fork of haskell/lsp that the language server is built with.
        koka-licences = import ./_haskell-licences.nix {
          inherit pkgs;
          inherit (toolchain) ghcWasm;
          name = "koka";
          hackage = import ./_koka/hackage.nix;
          sources = { inherit (config.packages.koka-lsp) lsp; };
        };

        koka-lsp = import ./_koka/lsp.nix {
          inherit inputs pkgs toolchain;
        };
        koka-shim = shim;
        koka-workers = config.npmTask {
          name = "koka-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) ../../languages/koka)
            ../../languages/ended.ts
            ../../languages/timers.ts
          ];
          script = ''
            ${linkShim}
            node languages/koka/build.ts $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
        inherit koka;
      };

      checks = {
        koka-conformance = cp.checkLanguage pkgs koka {
          diagnostic.text = "fun main()\n  println(1 + \"one\")\n";
          hover = {
            text = "fun main()\n  println(\"hi\")\n";
            line = 1;
            character = 4;
            contains = "println";
          };
          completion = {
            # The server completes from the last module that compiled, so the
            # document is one that does.
            text = "fun main()\n  println(\"x\")\n";
            line = 1;
            character = 9;
            label = "println";
          };
          wordCompletion = {
            text = "fun fst-lens(x : int) : int\n  x\n\nfun main()\n  println(fst-lens(1))\n";
            line = 4;
            character = 15;
            label = "fst-lens";
          };
          waits.text = ''
            import std/async
            import std/time/duration

            fun main()
              println("one")
              wait(100.milli-seconds)
              println("two")
          '';
        };

        # `sources' and `onReject = "skip"': my/ok compiles; my/bad does not, and
        # my/user imports it, so both are left out (the real compiler's verdict).
        koka-sources =
          let
            engine = self.engines.koka pkgs {
              sources.my = ../../languages/koka/fixtures/my;
              onReject = "skip";
            };
          in
          pkgs.runCommand "check-koka-sources"
            {
              nativeBuildInputs = [ pkgs.jq ];
              # For the binary cache (modules/dev/cache.nix), another site beside it.
              passthru.sites = [
                engine
                (self.engines.koka pkgs { sources.ok = ../../languages/koka/fixtures/my/ok.kk; })
              ];
            }
            ''
              files=$(jq -r '.files | keys[]' ${engine}/stdlib.json)
              echo "$files" | grep -qx 'my/ok.kk'
              ! echo "$files" | grep -q 'my/bad.kk\|my/user.kk'
              touch $out
            '';

        koka-examples = config.npmTask {
          name = "koka-examples";
          full = true;
          files = [
            (../../languages/koka + "/check.ts")
            ../../languages/sessions.ts
            (../../languages/koka + "/examples")
            (../../languages/koka + "/verdicts")
          ];
          script = "node languages/koka/check.ts ${koka} languages/koka/examples languages/koka/verdicts ${withState}";
          passthru.sites = [ withState ];
        };
      };
    };
}
