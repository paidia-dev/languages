# The Effekt language package (languages/effekt, the framework's docs/plan.md D8, D24):
#
#   packages.effekt           the package directory: manifest.json, the two
#                             workers, Effekt's compiler for JavaScript,
#                             Effekt's TextMate grammar (with the newer
#                             syntax it lacks) and its licence, and the
#                             examples. `engines.effekt pkgs { }`.
#   packages.effekt-workers   effekt-compiler.js (the compiler as a classic
#                             script, shared by both workers), compiler.js and
#                             lsp.js (the workers, each bundled)
#   engines.effekt pkgs { id ? ; name ? ; aliases ? ; sources ? { }; }
#                             the package with Effekt modules of your own to
#                             import. `sources' maps a name to a file,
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
#                             programs the kit cannot take, and the language
#                             server's help and hover (languages/effekt/check.ts)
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
# Effekt publishes no such artifact (a release carries the JVM jar only), so it
# is built here from the release's tag, with Kiama (a submodule), the way
# Effekt's own flake builds its compiler (effekt-nix's `buildEffektFromSource'):
# zaninime/sbt-derivation, a fixed-output derivation of the sbt dependencies
# (`depsHash'), then `sbt assembleJS' offline. effekt-nix itself carries no
# licence, so only its recipe is followed. The build takes about four minutes.
# It is not bit-reproducible: the order of the standard library's files and of
# the exported methods varies between builds (as in the website's weekly builds
# of one tag), so the cache serves a single build. Its licences: Effekt (MIT), Kiama
# (MPL-2.0), the Scala and Scala.js libraries (Apache-2.0); the file's header
# carries them into the package.
#
# To move to a newer release: add it to `compilers' below with both hashes as
# `lib.fakeHash', change `version', build `.#effekt-workers' twice and take each
# hash the error names (the source's, then the dependencies'), and run `nix
# flake check'. Scala.js's WebAssembly backend would run faster but needs Wasm
# 3.0 (GC, exnref) and drops `@JSExport', which the compiler's entry point is.
#
# Slow where overloads abound: the compiler tries each, many times slower in
# JavaScript than on the JVM, and programs of the size of a lens library took
# minutes (0.82.0). The first run checks the standard library (~1 s) and keeps
# it; then an example checks and compiles in under 0.1 s.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  version = "0.91.0";

  # A release's source (with Kiama, a submodule) and the hash of its sbt dependencies.
  compilers = {
    "0.91.0" = {
      hash = "sha256-W2vy7sY/oZowIpO9r3XAHhm8ul0AggYLIJ/wFn9MI6Y=";
      depsHash = "sha256-docRB4H9N32m8gGMZcrEe+16sfXKi7UuoMSkAqE4hkU=";
    };
  };

  pin =
    compilers.${version}
      or (throw "modules/languages/effekt.nix: no compiler for JavaScript is pinned for Effekt ${version}; the header says how to add one");
  releaseOf =
    pkgs:
    pkgs.fetchFromGitHub {
      owner = "effekt-lang";
      repo = "effekt";
      tag = "v${version}";
      fetchSubmodules = true;
      inherit (pin) hash;
    };
  # Of Scala's library, at the version that Effekt's build.sbt names. Its licence is Scala.js's too.
  scalaNotice =
    pkgs:
    pkgs.fetchurl {
      url = "https://raw.githubusercontent.com/scala/scala3/3.9.0/NOTICE.md";
      hash = "sha256-nIQE+v846u3uq1g5/ZisTYg+sBF6jdU7h4M29M+gbXA=";
    };

  source = lib.importJSON ../../languages/effekt/source.json // {
    inherit version;
  };

  mkEffektEngine =
    pkgs:
    {
      sources ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) effekt-workers;
      modulesJson = builtins.toFile "effekt-modules.json" (
        builtins.toJSON (
          lib.mapAttrs (_: builtins.readFile) (import ./_module-sources.nix { inherit lib; } "effekt" sources)
        )
      );
      scalajs = import ./_scala/scalajs-notices.nix { inherit pkgs; };
      release = releaseOf pkgs;
      src = pkgs.runCommand "effekt-package-src" { } ''
        mkdir -p $out/examples
        cp ${effekt-workers}/{compiler,lsp,effekt-compiler}.js $out/
        cp ${modulesJson} $out/modules.json
        cp ${../../languages/effekt/effekt.tmLanguage.json} $out/effekt.tmLanguage.json
        cp ${../../languages/effekt/effekt.tmLanguage.LICENSE.md} $out/effekt.tmLanguage.LICENSE.md
        cp ${release}/LICENSE $out/effekt.LICENSE
        cp ${release}/kiama/LICENSE $out/kiama.LICENSE
        cp ${scalajs.license} $out/scalajs.LICENSE
        cp ${scalajs.notice} $out/scalajs.NOTICE
        cp ${scalaNotice pkgs} $out/scala.NOTICE.md
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/effekt.nix";
            parts = [
              {
                name = "Effekt ${version}, with Kiama (MPL-2.0) as its submodule kiama";
                licence = "MIT";
                url = "https://github.com/effekt-lang/effekt/tree/v${version}";
              }
            ];
          }
        } $out/effekt.SOURCE.txt
        cp ${../../languages/effekt/examples}/*.{effekt,expected} $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "effekt";
      inherit src source;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.effekt` (modules/playgrounds.nix).
  flake.engines.effekt = cp.mkEngine "effekt" mkEffektEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      compilerBuild = import inputs.sbt-derivation {
        inherit pkgs version;
        pname = "effekt-compiler-js";
        src = releaseOf pkgs;
        depsSha256 = pin.depsHash;
        depsArchivalStrategy = "copy";
        # The compiler bridge, the libraries, and the Scala.js linker that `fullOptJS' loads.
        depsWarmupCommand = ''
          sbt scalaCompilerBridgeBinaryJar update effektJS/scalaJSLinkerImpl
        '';
        # Effekt has Scala identifiers outside ASCII.
        LANG = "C.UTF-8";
        LC_ALL = "C.UTF-8";
        buildPhase = ''
          runHook preBuild
          sbt assembleJS
          runHook postBuild
        '';
        installPhase = ''
          runHook preInstall
          install -Dm644 out/effekt.js $out/effekt.js
          runHook postInstall
        '';
      };
      compiler = "${compilerBuild}/effekt.js";

      effekt = self.engines.effekt pkgs { };
    in
    {
      toolchains.effekt.source = "https://github.com/effekt-lang/effekt";
      toolchains.effekt-grammar = {
        source = "https://github.com/effekt-lang/effekt-vscode";
        languages = [ "effekt" ];
        # The commit that the note beside the grammar names.
        version = lib.head (
          builtins.match ".* at ([0-9a-f]{40}),.*" (
            builtins.readFile ../../languages/effekt/effekt.tmLanguage.LICENSE.md
          )
        );
        branch = "main";
      };

      packages = {
        effekt-workers = config.npmTask {
          name = "effekt-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name
            ) ../../languages/effekt)
            ../../languages/own-names.ts
            ../../languages/timers.ts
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
          definition = {
            text = "def double(n: Int) = n * 2\ndef main() = println(double(2))\n";
            line = 1;
            character = 23;
            target = {
              line = 0;
              character = 4;
            };
          };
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
          waits.text = ''
            import io/time

            def main() = {
              println("one")
              sleep(100)
              println("two")
            }
          '';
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
        effekt-sources =
          let
            site = self.engines.effekt pkgs { sources.my = ../../languages/effekt/fixtures/my; };
          in
          config.npmTask {
            name = "effekt-sources";
            full = true;
            files = [
              (../../languages/effekt + "/check.ts")
              (../../languages/effekt + "/fixtures")
            ];
            script = "node languages/effekt/check.ts ${site} languages/effekt/fixtures/sources-examples";
            # For the binary cache (modules/dev/cache.nix), another site beside it.
            passthru.sites = [
              site
              (self.engines.effekt pkgs { sources.a = ../../languages/effekt/fixtures/my/a.effekt; })
            ];
          };
      };
    };
}
