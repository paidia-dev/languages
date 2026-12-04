# The Effekt language package (languages/effekt, the framework's docs/plan.md D8, D24):
#
#   packages.effekt           the package directory: manifest.json, the two
#                             workers, Effekt's compiler for JavaScript,
#                             Effekt's TextMate grammar with its licence, and
#                             the examples. `engines.effekt pkgs { }`.
#   packages.effekt-workers   effekt-compiler.js (the compiler as a classic
#                             script, shared by both workers), compiler.js and
#                             lsp.js (the workers, each bundled)
#   engines.effekt pkgs { id ? ; name ? ; aliases ? ; sources ? { }; }
#                             the package with Effekt modules of your own to
#                             import (`lib.mkEffektEngine' and `modules' are
#                             the old names). `sources' maps a name to a file,
#                             the module of that name (`{ "my/lib" =
#                             ./lib.effekt; }' for `import my/lib'), or to a
#                             directory, whose modules are named by their
#                             paths below it (`{ my = ./my; }': `my/a' from
#                             `./my/a.effekt'), the root module `my' being
#                             `./my.effekt' beside it (_module-sources.nix).
#   checks.effekt-sources     a program imports a module given as `sources'
#   checks.effekt-conformance the conformance kit on the package: a diagnostic,
#                             hover and completion, every example, cancellation
#   checks.effekt-examples    the examples again, with the type error and other
#                             programs the kit cannot take (languages/effekt/check.ts)
#
# Two workers (the framework's docs/protocol.md §3), both loading the compiler with
# `importScripts`, so a browser fetches it once:
#   compiler  serves `run`. It type-checks the document, compiles it for
#             Effekt's `js-web` backend and runs the JavaScript by importing a
#             blob: URL, which the frame's `script-src blob:' allows, so the
#             package needs policy `wasm', not `eval'. Its output is
#             `text/x-ansi' for the program's text and a diagnostics item for
#             compile errors and a runtime error (status `error').
#   lsp       serves the language features from the same compiler:
#             diagnostics (`typecheck'), hover (`infoAt') and completion,
#             which the compiler does not offer: it is lexical, read from the
#             sources of the modules a document imports.
#
# The compiler is the one effekt-lang.org's online editor runs: the Scala.js
# build of Effekt's compiler (`sbt assembleJS', effekt/js in effekt-lang/effekt),
# with the standard library compiled into it as an in-memory file system.
# Effekt publishes no such artifact -- a release carries the JVM jar only --
# but effekt-lang/effekt-website's `update compiler' workflow builds it from
# the newest release tag every week and commits it as src/effekt.js, the commit
# naming the compiler's commit. So `compilers' below maps a release to the
# website commit built from that release's tag, and the file is a fixed-output
# fetch from the official repository, pinned by hash. The build is not
# reproducible (each week's rebuild of one tag differs in bytes, not in size),
# hence one commit per release, the first after it. Its licences: Effekt (MIT),
# Kiama (MPL-2.0, compatible with GPL-3.0-or-later), the Scala and Scala.js
# libraries (Apache-2.0); the file's header carries them into the package.
#
# To move to a newer release: find the website commit "Github Action: update
# compiler <short sha>" whose submodule is the new tag's commit
# (`gh api repos/effekt-lang/effekt-website/commits?path=src/effekt.js'), add it
# below with `nix store prefetch-file' of its raw src/effekt.js, change
# `version', and run `nix flake check'. Building it from source instead is
# possible (the target is `effektJS/assembleJS'), at the cost of a Scala build
# and a dependency hash per release. Scala.js's WebAssembly backend would run
# faster but needs Wasm 3.0 (GC, exnref) and drops `@JSExport', which the
# compiler's entry point is.
#
# Slow: the compiler is many times slower in JavaScript than on the JVM where
# overloads abound (a type error that tries 80 of them lists each), and
# programs of the size of a lens library take minutes. The first run checks
# the standard library (~1 s) and keeps it. The examples are small.
{
  lib,
  self,
  cp,
  ...
}:
let
  version = "0.82.0";

  compilers = {
    "0.82.0" = {
      websiteRev = "bad3dd7269c521bb1ee8e240e8320a91d9ed2677"; # update compiler 03570ed (v0.82.0)
      hash = "sha256-yDY3j6JGRSvJExTgMbY71tJk8RDiPTKhas4WFglQAOI=";
    };
  };

  source = lib.importJSON ../../languages/effekt/source.json // {
    inherit version;
  };

  mkEffektEngine =
    pkgs:
    {
      sources ? { },
      # The old name of `sources': a module per name, a file each.
      modules ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) effekt-workers;
      modulesJson = builtins.toFile "effekt-modules.json" (
        builtins.toJSON (
          lib.mapAttrs (_: builtins.readFile) (
            import ./_module-sources.nix { inherit lib; } "effekt" (modules // sources)
          )
        )
      );
      src = pkgs.runCommand "effekt-package-src" { } ''
        mkdir -p $out/examples
        cp ${effekt-workers}/{compiler,lsp,effekt-compiler}.js $out/
        cp ${modulesJson} $out/modules.json
        cp ${../../languages/effekt/effekt.tmLanguage.json} $out/effekt.tmLanguage.json
        cp ${../../languages/effekt/effekt.tmLanguage.LICENSE.md} $out/effekt.tmLanguage.LICENSE.md
        cp ${../../languages/effekt/examples}/*.{effekt,expected} $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "effekt";
      inherit src source;
    };
in
{
  # What flakeModules.default calls for `playgrounds.languages.effekt` (modules/playgrounds.nix).
  flake.engines.effekt = cp.mkEngine "effekt" mkEffektEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      pin =
        compilers.${version}
          or (throw "modules/languages/effekt.nix: no compiler for JavaScript is pinned for Effekt ${version}; the header says how to add one");
      compiler = pkgs.fetchurl {
        name = "effekt-${version}-compiler.js";
        url = "https://raw.githubusercontent.com/effekt-lang/effekt-website/${pin.websiteRev}/src/effekt.js";
        inherit (pin) hash;
      };

      effekt = self.engines.effekt pkgs { };
    in
    {
      packages = {
        effekt-workers = config.npmTask {
          name = "effekt-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name
            ) ../../languages/effekt)
          ];
          script = ''
            mkdir $TMPDIR/workers
            node languages/effekt/build.ts $TMPDIR/workers ${compiler} ${version}
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
        inherit effekt;
      };

      checks = {
        effekt-conformance = cp.checkLanguage pkgs effekt {
          diagnostic.text = "def main() = {\n  val n: Int = \"one\"\n  println(n)\n}\n";
          hover = {
            text = "def main() = println(\"hi\")\n";
            line = 0;
            character = 14;
            contains = "println";
          };
          completion = {
            text = "def main() = pri\n";
            line = 0;
            character = 16;
            label = "println";
          };
        };

        effekt-examples = config.npmTask {
          name = "effekt-examples";
          full = true;
          files = [
            (../../languages/effekt + "/check.ts")
            (../../languages/effekt + "/examples")
          ];
          script = "node languages/effekt/check.ts ${effekt} languages/effekt/examples";
        };

        # `sources': a program imports a module of the site's own.
        effekt-sources = config.npmTask {
          name = "effekt-sources";
          full = true;
          files = [
            (../../languages/effekt + "/check.ts")
            (../../languages/effekt + "/fixtures")
          ];
          script = "node languages/effekt/check.ts ${
            self.engines.effekt pkgs { sources.my = ../../languages/effekt/fixtures/my; }
          } languages/effekt/fixtures/sources-examples";
        };
      };
    };
}
