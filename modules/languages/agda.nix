# The Agda language package (languages/agda, the framework's docs/plan.md D30):
#
#   packages.agda            the package directory: manifest.json, the two
#                            workers, Agda 2.8.0 for WebAssembly, the part of
#                            the standard library it bundles (sources and
#                            precompiled interfaces), the TextMate grammar
#                            with its licence, and the examples.
#                            `engines.agda pkgs { }` with the default list.
#   packages.agda-wasm       agda.wasm, from the agda-wasm-dist release
#   packages.agda-stdlib     stdlib.bin, built from the library by Agda itself
#   packages.agda-workers    check.js and lsp.js, the two workers bundled
#   engines.agda pkgs { id ? ; name ? ; aliases ? ; libraries ? defaultModules; }
#                            the package with a standard-library module list
#                            of your own: the modules a program may import,
#                            each with everything it imports, precompiled
#                            (`lib.mkAgdaEngine' and `modules' are the old
#                            names).
#   checks.agda-conformance  the conformance kit on the package: a diagnostic,
#                            hover and completion, every example, cancellation
#   checks.agda-examples     the three outputs and a name's detail on fixed
#                            programs, with the type error the kit does not
#                            compare (languages/agda/verify.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   check  serves `run` (type-check the module), `goals` (a goal's type and
#          context, as the goals kind: each name a tag, whose detail
#          `playground/inspect` gives, the framework's D95) and `normalise`
#          (the selection's normal form). Agda checks a module whole: no steps.
#   lsp    diagnostics, hover (the type of the name, or a goal's context) and
#          completion. It is a small server of our own around Agda, because the
#          Agda Language Server needs a blocking stdin (see below).
#
# One Agda run per request, not a server (D7). Agda's `--interaction-json`
# reads its commands from stdin and blocks for more, which in a browser needs
# SharedArrayBuffer. A run here writes every command to stdin first, so Agda
# reads to the end of its input and exits, and a fresh instance (a fraction of
# a second) answers each request. Nothing stays in memory between requests.
#
# Pinned: the agda-wasm-dist release v2.8.0-ghc9.10.3-r0 (MIT; Agda 2.8.0, MIT,
# built by GHC 9.10.3's WebAssembly backend), whose `opt/agda-opt.wasm` is
# the optimised build, 31 MB against 104 MB; and the standard library v2.3 (MIT),
# the release tested with Agda 2.8.0 (v2.4 and later target 2.9). The artifacts
# are fetched by hash here, not through npm. The GHC runtime (BSD-3-Clause)
# and GMP (LGPL-3.0-or-later) are in the wasm.
#
# The standard library takes 135 s to check from source in WebAssembly for
# one module and its imports, so the package bundles it precompiled: the build
# loads a module importing `modules` with the same Agda the page runs, under
# Node.js, and keeps the sources and interfaces of what Agda checked
# (languages/agda/stdlib.ts). Agda trusts an interface when its source's
# hash matches.
#
# The grammar is the one GitHub uses (agda/agda-github-syntax-highlighting,
# MIT), converted from YAML. The WASI implementation the workers run on is
# browser_wasi_shim (MIT OR Apache-2.0), fetched by hash by modules/languages/koka.nix
# and used here as there; languages/koka/shim.d.ts declares the part of it
# the workers use.
#
# To move to a newer Agda: take the release's zip from agda-wasm-dist (the
# `v2.8.0-…` tags; one is built by GHC 9.10.3, an earlier by 9.10.2), the
# matching standard library release, and `nix store prefetch-file` for the hashes.
{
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
    );
  };

  mkAgdaEngine =
    pkgs:
    {
      # The standard library's modules to ship; `modules' is the old name.
      libraries ? null,
      modules ? defaultModules,
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) agda-wasm agda-workers agda-grammar;
      shipped = if libraries != null then libraries else modules;
      stdlib = pkgs.runCommand "agda-stdlib-bundle" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
        cp -r ${stdlibSources} work
        chmod -R u+w work
        mkdir -p work/languages/agda/node_modules/@bjorn3
        ln -s ${
          self.packages.${system}.koka-shim
        } work/languages/agda/node_modules/@bjorn3/browser_wasi_shim
        node work/languages/agda/stdlib.ts ${agda-wasm}/agda.wasm ${
          self.packages.${system}.agda-stdlib-source
        } ${lib.escapeShellArg (lib.concatStringsSep "," shipped)} $out
      '';

      src = pkgs.runCommand "agda-package-src" { } ''
        mkdir -p $out/examples
        cp ${agda-workers}/{check,lsp}.js $out/
        cp ${agda-wasm}/agda.wasm $out/
        cp ${stdlib} $out/stdlib.bin
        cp ${agda-grammar}/agda.tmLanguage.json $out/
        cp ${agda-grammar}/agda.tmLanguage.LICENSE $out/
        cp ${agda-wasm}/LICENSE.agda $out/
        cp ${agda-wasm}/LICENSE.agda-wasm-dist $out/
        cp ${self.packages.${system}.agda-stdlib-source}/LICENCE $out/LICENSE.agda-stdlib
        cp ${self.packages.${system}.koka-shim}/LICENSE-MIT $out/browser_wasi_shim.LICENSE-MIT
        cp ${../../languages/agda/examples}/*.{agda,expected} $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "agda";
      inherit src;
      # agda.wasm (30 MiB) and stdlib.bin (25.2 MiB with the default modules) are over 25 MiB:
      # assemble stores each in parts (the framework's packages/build/assemble.ts), which the host joins.
      inherit source;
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

      release = "v2.8.0-ghc9.10.3-r0";
      grammarRev = "ba5005841ff9bdc5186af68befd58ed456fc7a8c";
    in
    {
      packages = {
        inherit agda;

        agda-wasm =
          pkgs.runCommand "agda-wasm-2.8.0"
            {
              nativeBuildInputs = [ pkgs.unzip ];
              zip = pkgs.fetchurl {
                url = "https://github.com/agda-web/agda-wasm-dist/releases/download/${release}/agda-wasm-${release}.zip";
                hash = "sha256-GqL7IOjHi/sO4bryS+lRe2GtL35FxcGW33Kgn2DZgdQ=";
              };
              licenseAgda = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/agda/agda/v2.8.0/LICENSE";
                hash = "sha256-oH2pQ9eipzWyya1s06e9uNSQjkFg1DeHxzZfhx4wt9k=";
              };
              licenseDist = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/agda-web/agda-wasm-dist/${release}/LICENSE";
                hash = "sha256-/Lvb1uFYaRMlQieMgKJGrY+FUtJaKDspmnmwUkO9pC0=";
              };
            }
            ''
              mkdir $out
              unzip -p $zip opt/agda-opt.wasm > $out/agda.wasm
              cp $licenseAgda $out/LICENSE.agda
              cp $licenseDist $out/LICENSE.agda-wasm-dist
            '';

        agda-stdlib-source = pkgs.fetchzip {
          url = "https://github.com/agda/agda-stdlib/archive/refs/tags/v2.3.tar.gz";
          hash = "sha256-JOeoek6OfyIk9vwTj5QUJU6LnRzwfiG0e0ysW6zbhZ8=";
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
            (../../languages/agda + "/examples")
          ];
          script = "node languages/agda/verify.ts ${agda} languages/agda/examples";
        };
      };
    };
}
