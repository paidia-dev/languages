# The Twelf language package (languages/twelf; docs/plan.md L57):
#
#   packages.twelf          the package directory: manifest.json, the workers, Twelf for
#                           WebAssembly, the TextMate grammar and the examples, each part with its
#                           licence. `engines.twelf pkgs { }`.
#   packages.twelf-wasm     twelf.wasm, Twelf compiled by MLton for WASI (_twelf/wasm.nix); its
#                           `mltonWasi' is MLton with that target's runtime (_twelf/mlton-wasi.nix)
#   packages.twelf-workers  check.js, signature.js and lsp.js, the workers bundled
#   engines.twelf pkgs { id ? ; name ? ; aliases ? ; }
#   checks.twelf-conformance the conformance kit on the package: a diagnostic, hover and completion,
#                           every example, cancellation
#   checks.twelf-examples   the three outputs, the editor and lines hidden from the reader on fixed
#                           signatures (languages/twelf/verify.ts)
#   checks.twelf-upstream   Twelf's own examples, exercises and tests, against the answers of
#                           native Twelf of the same commit (languages/twelf/upstream.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   check  serves `run' (all that Twelf prints), `answers' (of the queries) and `theorems' (modes,
#          worlds, termination, coverage, totality). Each runs in a worker of its own,
#          signature.js, which ends with the run.
#   lsp    checks the signature as it is typed, without its searches, for diagnostics, hover,
#          completion and definitions.
#
# The WASI implementation the workers run on is browser_wasi_shim (MIT OR Apache-2.0), fetched by
# hash by modules/languages/koka.nix.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  source = lib.importJSON ../../languages/twelf/source.json;

  mkTwelfEngine =
    pkgs: _:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) koka-shim twelf-wasm twelf-workers;
    in
    cp.mkLanguage pkgs {
      id = "twelf";
      inherit source;
      src = pkgs.runCommand "twelf-package-src" { } ''
        mkdir -p $out/examples
        cp ${twelf-workers}/{check,signature,lsp}.js ${twelf-wasm}/twelf.wasm $out/
        cp ${twelf-wasm}/{twelf.LICENSE,gmp.LICENSE,twelf.THIRD-PARTY-NOTICES.txt} $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/_twelf/wasm.nix";
            parts = [
              {
                package = twelf-wasm;
                licence = "BSD-2-Clause";
              }
              {
                package = pkgs.gmp;
                licence = "LGPL-3.0-or-later";
              }
            ];
          }
        } $out/twelf.SOURCE.txt
        cp ${../../languages/twelf/twelf.tmLanguage.json} $out/twelf.tmLanguage.json
        cp ${koka-shim}/LICENSE-MIT $out/browser_wasi_shim.LICENSE-MIT
        cp ${../../languages/twelf/examples}/*.{elf,expected} $out/examples/
      '';
    };
in
{
  # What flakeModules.default calls for `paidia.languages.twelf' (modules/playgrounds.nix).
  flake.engines.twelf = cp.mkEngine "twelf" mkTwelfEngine;

  perSystem =
    { config, pkgs, ... }:
    let
      twelf = self.engines.twelf pkgs { };

      # Twelf's server for this machine, from the same source: what the check compares with.
      native = pkgs.stdenv.mkDerivation {
        pname = "twelf-native";
        inherit (config.packages.twelf-wasm) version src;
        nativeBuildInputs = [ pkgs.mlton20241230 ];
        buildInputs = [ pkgs.gmp ];
        postPatch = ''
          echo 'structure BuildId = struct val revision = "" val date = "" val hostname = "" end' \
            > src/frontend/buildid.sml
        '';
        buildPhase = ''
          mlton -default-ann 'nonexhaustiveMatch ignore' -default-ann 'nonexhaustiveBind ignore' \
            -output twelf-server build/twelf-server-mlton.mlb
        '';
        installPhase = "install -D twelf-server $out/bin/twelf-server";
      };
    in
    {
      toolchains.twelf = {
        source = "https://github.com/standardml/twelf";
        version = config.packages.twelf-wasm.src.rev;
        branch = "main";
      };

      packages = {
        inherit twelf;
        twelf-wasm = import ./_twelf/wasm.nix { inherit inputs lib pkgs; };

        twelf-workers = config.npmTask {
          name = "twelf-workers";
          files = [
            ../../languages/gather.ts
            ../../languages/nested.ts
            ../../languages/twelf/source.json
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name
            ) ../../languages/twelf)
          ];
          script = ''
            mkdir -p languages/twelf/node_modules/@bjorn3
            ln -s ${config.packages.koka-shim} languages/twelf/node_modules/@bjorn3/browser_wasi_shim
            node languages/twelf/build.ts $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        twelf-conformance = cp.checkLanguage pkgs twelf {
          diagnostic.text = "nat : type.\nz : nat.\ns : nat -> nat.\none = s s.\n";
          hover = {
            text = "nat : type.\nz : nat.\nid : {N:nat} nat -> type.\n";
            line = 2;
            character = 1;
            contains = "id : nat -> nat -> type.";
          };
          completion = {
            text = "nat : type.\nzero : nat.\n";
            line = 2;
            character = 0;
            label = "zero";
          };
        };

        twelf-examples = config.npmTask {
          name = "twelf-examples";
          full = true;
          files = [
            (../../languages/twelf + "/verify.ts")
            ../../languages/late-lines.check.ts
            (../../languages/twelf + "/examples")
          ];
          script = "node languages/twelf/verify.ts ${twelf} languages/twelf/examples";
        };

        twelf-upstream = config.npmTask {
          name = "twelf-upstream";
          full = true;
          files = [ (../../languages/twelf + "/upstream.ts") ];
          script = "node languages/twelf/upstream.ts ${twelf} ${native}/bin/twelf-server ${config.packages.twelf-wasm.src}";
        };
      };
    };
}
