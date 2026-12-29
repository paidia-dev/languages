# The Agda language package (languages/agda, the framework's docs/plan.md D30;
# Agda 2.9.0, docs/plan.md L27):
#
#   packages.agda            the package directory: manifest.json, the two
#                            workers, Agda 2.9.0 for WebAssembly, the part of
#                            the standard library it bundles (sources and
#                            precompiled interfaces), the TextMate grammar
#                            with its licence, and the examples.
#                            `engines.agda pkgs { }` with the default list.
#   packages.agda-wasm       agda.wasm, built from Agda's release (_agda/wasm.nix)
#   packages.agda-licences   the licence texts of what it links (_haskell-licences.nix)
#   packages.agda-stdlib-source  the standard library's release
#   packages.agda-workers    check.js and lsp.js, the two workers bundled
#   engines.agda pkgs { id ? ; name ? ; aliases ? ; libraries ? defaultModules; }
#                            the package with a standard-library module list
#                            of your own: the modules a program may import,
#                            each with everything it imports, precompiled;
#                            `[ ]` for none, a package without the library.
#   checks.agda-conformance  the conformance kit on the package: a diagnostic,
#                            hover and completion, every example, cancellation
#   checks.agda-examples     the three outputs and a name's detail on fixed
#                            programs, with the type error the kit does not
#                            compare, on the package and on one without the
#                            library (languages/agda/verify.ts)
#   checks.agda-lsp          the language server's answers and how soon they
#                            come, with an Agda that stays and with one for
#                            each check (languages/agda/lsp.check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   check  serves `run` (type-check the module), `goals` (a goal's type and
#          context, as the goals kind: each name a tag, whose detail
#          `playground/inspect` gives, the framework's D95) and `normalise`
#          (the selection's normal form). Agda checks a module whole: no steps.
#          Each may take 120 s: the example that imports from the
#          standard library takes about 8 s on a laptop, and a phone is slower.
#   lsp    diagnostics, hover (the type of the name, or a goal's context),
#          completion, and from Agda's own highlighting the names' colours,
#          definitions and references (docs/plan.md L125). It is a small server
#          of our own around Agda, because the Agda Language Server needs a
#          blocking stdin (see below).
#
# Agda's `--interaction-json` reads its commands from stdin and blocks for more,
# which a worker can do only with SharedArrayBuffer (D7). Where the browser can
# suspend WebAssembly (JSPI), Agda is suspended there and stays in each worker
# for the next text (languages/agda/staying.ts); elsewhere each text has an Agda
# of its own, whose stdin ends after the last command (docs/plan.md L27). The
# language server asks a check for all that the editor may want of its text, and
# keeps the answers (docs/plan.md L81).
#
# Pinned: Agda 2.9.0 (MIT), the release's tarball from Hackage, built by GHC
# 9.10's WebAssembly backend (ghc-wasm-meta, the input of that name) as Agda's
# own workflow builds it, with the Hackage packages of _agda/hackage.nix; and
# the standard library v2.4.1 (MIT), the release tested with Agda 2.9.0. The
# GHC runtime (BSD-3-Clause) and GMP (LGPL-3.0-or-later) are in the wasm.
#
# The standard library takes about two minutes to check from source in
# WebAssembly for the default modules (154 with their imports), so the
# package bundles it precompiled: the build loads a module importing
# `modules` with the same Agda the page runs, under Node.js, and keeps the
# sources and interfaces of what Agda checked (languages/agda/stdlib.ts).
# Agda trusts an interface when its source's hash matches. With
# `libraries = [ ]` stdlib.bin is an empty archive.
#
# The grammar is the one GitHub uses (agda/agda-github-syntax-highlighting,
# MIT), converted from YAML. The symbols that a reader types by name are those of the extension for VS Code
# (banacorn/agda-mode-vscode, MIT; _symbols.nix). The Emacs mode's own table is newer, but it takes `\to' and
# `\lambda' from an input method of Emacs, which is under the GPL. The WASI implementation the workers run on is
# browser_wasi_shim (MIT OR Apache-2.0), fetched by hash by modules/languages/koka.nix
# and used here as there; languages/koka/shim.d.ts declares the part of it
# the workers use.
#
# To move to a newer Agda: change `version' and the hash in _agda/wasm.nix and
# redo the solve outside the sandbox: unpack the release's tarball, write a
# cabal.project with `packages: .', an `index-state' and ghc-wasm-meta's
# cabal.project.local, then `cabal update' and `cabal build --dry-run exe:agda
# -foptimise-heavily -fignore-build-tool-depends --with-compiler=wasm32-wasi-ghc
# --with-hc-pkg=wasm32-wasi-ghc-pkg'. Write _agda/hackage.nix from
# dist-newstyle/cache/plan.json: each `repo-tar' package's tarball hash and the
# latest .cabal revision at the index-state (Hackage's `/package/<p>/revisions/'
# gives each revision's sha256). Move the standard library to the release
# tested with it, and regenerate the examples' `.expected' files if Agda's
# messages changed. The GHC flavour follows Agda's flake (`ghc-wasm.packages').
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  source = lib.importJSON ../../languages/agda/source.json;

  # The modules a program may import: what a first lesson reaches for. Each
  # one's imports come with it.
  defaultModules = [
    "Data.Bool"
    "Data.Empty"
    "Data.Fin"
    "Data.List"
    "Data.Maybe"
    "Data.Nat"
    "Data.Nat.Properties"
    "Data.Product"
    "Data.Sum"
    "Data.Unit"
    "Function"
    "Relation.Binary.PropositionalEquality"
    "Relation.Nullary"
  ];

  # What stdlib.ts reads.
  stdlibSources = lib.fileset.toSource {
    root = ../..;
    fileset = lib.fileset.unions (
      map (f: ../../languages/agda + "/${f}") [
        "commands.ts"
        "engine.ts"
        "messages.ts"
        "stdlib.ts"
      ]
      ++ [ ../../languages/pack.ts ]
    );
  };

  # The symbols that a reader types by name: the table of Agda's extension for VS Code.
  symbolsSource = "https://github.com/banacorn/agda-mode-vscode";
  symbolsVersion = "0.12.5";
  symbolsFrom =
    pkgs:
    let
      raw = "https://raw.githubusercontent.com/banacorn/agda-mode-vscode/v${symbolsVersion}";
    in
    import ./_symbols.nix { inherit pkgs; } {
      id = "agda";
      table = pkgs.fetchurl {
        url = "${raw}/asset/keymap.js";
        hash = "sha256-UqJro/GI0fVyIdLNTHYpeiM6nAacUdP0ms8So3lTvwY=";
      };
      licence = pkgs.fetchurl {
        url = "${raw}/LICENSE";
        hash = "sha256-YDg/QTdr8yY5/JP9+JUFTH4a7TBOLwqebQg0Gfo7Uk0=";
      };
      from = "${symbolsSource}/blob/v${symbolsVersion}/asset/keymap.js";
    };

  mkAgdaEngine =
    pkgs:
    {
      # The standard library's modules to ship, `[ ]' for none.
      libraries ? defaultModules,
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        agda-grammar
        agda-licences
        agda-wasm
        agda-workers
        ;
      withStdlib = libraries != [ ];
      stdlib = pkgs.runCommand "agda-stdlib-bundle" { nativeBuildInputs = [ pkgs.nodejs_26 ]; } ''
        cp -r ${stdlibSources} work
        chmod -R u+w work
        mkdir -p work/languages/agda/node_modules/@bjorn3
        ln -s ${
          self.packages.${system}.koka-shim
        } work/languages/agda/node_modules/@bjorn3/browser_wasi_shim
        node work/languages/agda/stdlib.ts ${agda-wasm}/agda.wasm ${
          self.packages.${system}.agda-stdlib-source
        } ${lib.escapeShellArg (lib.concatStringsSep "," libraries)} $out
      '';

      src = pkgs.runCommand "agda-package-src" { } ''
        mkdir -p $out/examples
        cp ${agda-workers}/{check,lsp}.js $out/
        cp ${agda-wasm}/agda.wasm $out/
        cp ${stdlib} $out/stdlib.bin
        cp ${agda-grammar}/agda.tmLanguage.json $out/
        cp ${agda-grammar}/agda.tmLanguage.LICENSE $out/
        cp ${symbolsFrom pkgs}/* $out/
        cp ${agda-wasm}/LICENSE.agda $out/
        cp ${self.packages.${system}.koka-shim}/LICENSE-MIT $out/browser_wasi_shim.LICENSE-MIT
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/_agda/wasm.nix";
            parts = [
              {
                name = "Agda ${agda-wasm.version}";
                licence = "MIT";
                url = "https://hackage.haskell.org/package/Agda-${agda-wasm.version}";
              }
              {
                name = "Each package of Hackage that THIRD-PARTY-NOTICES names";
                licence = "its licence there";
                url = "https://hackage.haskell.org/package/<name>-<version>";
              }
              {
                name = "GMP 6.3.0";
                licence = "LGPL-3.0-or-later";
                url = "https://gmplib.org/download/gmp/gmp-6.3.0.tar.xz";
              }
            ];
          }
        } $out/agda.SOURCE.txt
        cp ${agda-licences}/* $out/
        cp ${../../languages/agda/examples}/*.{agda,expected} $out/examples/
        ${
          if withStdlib then
            "cp ${self.packages.${system}.agda-stdlib-source}/LICENCE $out/LICENSE.agda-stdlib"
          else
            "rm $out/examples/stdlib.*"
        }
      '';

      # Without the library, neither the description nor an example claims it.
      withLibrary = ", with part of the standard library.";
      manifest =
        if withStdlib then
          source
        else
          assert lib.hasSuffix withLibrary source.description;
          source
          // {
            description = lib.removeSuffix withLibrary source.description + ".";
            examples = builtins.filter (e: e.path != "examples/stdlib.agda") source.examples;
          };
    in
    cp.mkLanguage pkgs {
      id = "agda";
      inherit src;
      # agda.wasm (27.7 MiB) and stdlib.bin (16.6 MiB with the default modules) are over 16 MiB:
      # assemble stores each in parts (the framework's packages/build/assemble.ts), which the host joins.
      source = manifest;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.agda` (modules/playgrounds.nix).
  flake.engines.agda = cp.mkEngine "agda" mkAgdaEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      agda = self.engines.agda pkgs { };
      # The package without the standard library.
      bare = self.engines.agda pkgs { libraries = [ ]; };

      stdlibVersion = "2.4.1";
      grammarRev = "ba5005841ff9bdc5186af68befd58ed456fc7a8c";
    in
    {
      toolchains.agda.source = "https://github.com/agda/agda";
      toolchains.agda-stdlib = {
        source = "https://github.com/agda/agda-stdlib";
        languages = [ "agda" ];
        version = stdlibVersion;
      };
      toolchains.agda-grammar = {
        source = "https://github.com/agda/agda-github-syntax-highlighting";
        languages = [ "agda" ];
        version = grammarRev;
        branch = "master";
      };

      toolchains.agda-symbols = {
        source = symbolsSource;
        languages = [ "agda" ];
        version = symbolsVersion;
      };

      packages = {
        inherit agda;

        agda-wasm = import ./_agda/wasm.nix { inherit inputs lib pkgs; };

        agda-licences = import ./_haskell-licences.nix {
          inherit pkgs;
          inherit (config.packages.agda-wasm) ghcWasm;
          name = "agda";
          hackage = import ./_agda/hackage.nix;
        };

        agda-stdlib-source = pkgs.fetchzip {
          url = "https://github.com/agda/agda-stdlib/archive/refs/tags/v${stdlibVersion}.tar.gz";
          hash = "sha256-7TFjdpqG6tv6qTtWdaGhVXXR7RJYL1R4QlKkYaWdVvI=";
        };

        agda-grammar =
          pkgs.runCommand "agda-grammar"
            {
              nativeBuildInputs = [ pkgs.yq-go ];
              yaml = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/agda/agda-github-syntax-highlighting/${grammarRev}/Agda.yml";
                hash = "sha256-ho6RMJKfGLBh8XCOo1pViBeO82CMiXnL0q+XpvN3h/0=";
              };
              licence = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/agda/agda-github-syntax-highlighting/${grammarRev}/LICENSE";
                hash = "sha256-zJyPaQKq8AaubMn+XthbQh4OwL3Tzmqc/AnMyE4SUnE=";
              };
            }
            ''
              mkdir $out
              yq -o=json '.' $yaml > $out/agda.tmLanguage.json
              cp $licence $out/agda.tmLanguage.LICENSE
            '';

        agda-workers = config.npmTask {
          name = "agda-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) ../../languages/agda)
            ../../languages/library-text.ts
            ../../languages/pack.ts
          ];
          script = ''
            mkdir -p languages/agda/node_modules/@bjorn3
            ln -s ${config.packages.koka-shim} languages/agda/node_modules/@bjorn3/browser_wasi_shim
            node languages/agda/build.ts $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        agda-conformance = cp.checkLanguage pkgs agda {
          diagnostic.text = "module T where\nfoo : Set\nfoo = bar\n";
          hover = {
            text = "module T where\ndata N : Set where\n  z : N\n  s : N → N\n";
            line = 3;
            character = 2;
            contains = "N → N";
          };
          completion = {
            text = "module T where\ndat";
            line = 1;
            character = 3;
            label = "data";
          };
        };

        agda-examples = config.npmTask {
          name = "agda-examples";
          full = true;
          files = [
            (../../languages/agda + "/verify.ts")
            (../../languages/agda + "/expect.ts")
            (../../languages/agda + "/examples")
          ];
          script = ''
            node languages/agda/verify.ts ${agda} languages/agda/examples
            # Without JSPI, so that each run has an Agda of its own.
            node --import 'data:text/javascript,delete WebAssembly.Suspending' \
              languages/agda/verify.ts ${bare} ${bare}/examples --without-library
          '';
          # For the binary cache (modules/dev/cache.nix), another site beside it.
          passthru.sites = [
            bare
            (self.engines.agda pkgs { libraries = [ "Data.Nat" ]; })
          ];
        };

        agda-lsp = config.npmTask {
          name = "agda-lsp";
          full = true;
          files = [
            (../../languages/agda + "/lsp.check.ts")
            (../../languages/agda + "/highlighting.ts")
            (../../languages/agda + "/expect.ts")
            (../../languages/agda + "/examples")
          ];
          script = ''
            node languages/agda/lsp.check.ts ${agda} languages/agda/examples
            node --import 'data:text/javascript,delete WebAssembly.Suspending' \
              languages/agda/lsp.check.ts ${agda} languages/agda/examples
          '';
        };
      };
    };
}
