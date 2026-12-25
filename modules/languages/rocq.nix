# The Rocq language package (languages/rocq, the framework's docs/plan.md D29):
#
#   packages.rocq             a package directory: manifest.json, the worker, coq-lsp's
#                             WebAssembly worker with its Stdlib, the grammar with its
#                             licences, and the examples
#   packages.rocq-worker      worker.js, the package's own worker (an adapter around
#                             coq-lsp's), bundled; the package on a remote, `rocq-server'
#                             (rocq-server.nix), has the same adapter
#   packages.rocq-coq-lsp     the files of coq-lsp's WebAssembly worker, unpacked from the
#                             extension's .vsix, with the library repacked
#   checks.rocq-conformance   the conformance kit: a diagnostic, hover and completion,
#                             every example, cancellation, stepping
#   checks.rocq-examples      what the kit does not ask: every example twice, the goals with
#                             their names, tags and a name's detail, steps, the diagnostics
#                             of a whole document (languages/rocq/verify.ts)
#   checks.rocq-libraries     a published library and a theory of the site's own in a run and
#                             in the editor; one with an OCaml plugin, and a proof that
#                             fails, stop the build
#
# One worker serves both `lsp` and `outputs`: coq-lsp checks documents in the worker's own
# memory, and a second worker would load Rocq and its library again. The package's
# worker.js loads coq-lsp's `wacoq_worker.js` (OCaml bytecode run by ocamlrun in
# WebAssembly: waCoq, from jsCoq) and drives it. It needs no SharedArrayBuffer: that only
# makes coq-lsp's interrupts work, and the host's timeout restarts the worker instead.
# It steps (the framework's D95): a sentence on or back, or to a place, by coq-lsp's
# sentences; what coq-lsp still checks is drawn beside the code; the goals are tagged
# text, each name's detail Rocq's `About` (languages/rocq/adapter.ts).
#
# Pinned: the coq-lsp 0.2.4 extension (Rocq 9.1.0, OCaml 4.12 bytecode) from Open VSX, by
# the hash of the .vsix. It is the newest release with a web build there: the 0.2.5
# release on GitHub is source only. LGPL-2.1-or-later (GPL-3.0-or-later too, per file),
# which covers the worker, ocamlrun and the library; the grammar is vscoq's (MIT). The
# bundled worker also holds fflate (MIT), whose notice its bundler dropped, and wasi-kernel
# (ISC, as npm says of it: it has no notice). Rocq's micromega plugin holds `sos' from HOL Light, under a licence of its own
# that the .vsix leaves out: it comes from the source of Rocq 9.1.
#
# `engines.rocq pkgs { libraries = [ "coq-record-update" ]; sources = { Mine = ./Mine; }; }' adds
# libraries (./_libraries.nix): names in nixpkgs' `rocqPackages_9_1', packages or source trees, and
# directories of `.v' files. coq-lsp's own Rocq compiles them when the package is built
# (languages/rocq/libraries.ts), as no other makes `.vo' files that it reads. A library with an
# OCaml plugin cannot be there, and MathComp 2 needs one (Elpi's): that is `rocq-server''s.
#
# core-fs.zip is repacked (languages/rocq/repack.py): without the library's sources and
# cross-reference tables, which checking never reads, and stored, so that the host's
# brotli compresses across the archive.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/rocq;
  version = "0.2.4";
  rocqVersion = "9.1.0";

  # The editor's settings, the outputs and the examples, which rocq-server.nix has too.
  shared = import ./_rocq/source.nix { inherit lib; };

  # coq-lsp's own files, as the extension lays them out under wasm-bin/.
  wasmFiles = [
    "wacoq_worker.js"
    "wacoq_worker.bc"
    "core-fs.zip"
    "dllbigstringaf_stubs.wasm"
    "dllcoqperf_stubs.wasm"
    "dllcoqrun_stubs.wasm"
    "dlllib_stubs.wasm"
    "node_modules/@ocaml-wasm/4.12--janestreet-base/bin/dllbase_internalhash_types_stubs.wasm"
    "node_modules/@ocaml-wasm/4.12--janestreet-base/bin/dllbase_stubs.wasm"
    "node_modules/@ocaml-wasm/4.12--num/bin/dllnums.wasm"
    "node_modules/@ocaml-wasm/4.12--zarith/bin/dllzarith.wasm"
    "node_modules/ocaml-wasm/bin/dllcamlstr.wasm"
    "node_modules/ocaml-wasm/bin/dllthreads.wasm"
    "node_modules/ocaml-wasm/bin/dllunix.wasm"
    "node_modules/ocaml-wasm/bin/ocamlrun.wasm"
  ];

  mkPackage =
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) rocq-worker rocq-coq-lsp;
      added = import ./_libraries.nix { inherit lib pkgs; } {
        language = "rocq";
        inherit libraries sources;
        set = pkgs.rocqPackages_9_1;
        setName = "pkgs.rocqPackages_9_1";
        needs = import ./_rocq/needs.nix;
        # What is compiled here is a package's source.
        describe =
          library:
          if library ? src then
            {
              name = library.pname or (lib.getName library);
              inherit (library) version;
              path = "${pkgs.srcOnly {
                inherit (library) name src;
                patches = library.patches or [ ];
                stdenv = pkgs.stdenvNoCC;
              }}";
            }
          else
            {
              name = "${library}";
              path = "${library}";
            };
        modules = "v";
        scripts = map (name: root + "/${name}") [
          "compile.ts"
          "libraries.ts"
          "site.ts"
          "theories.ts"
        ];
        arguments = [ "${rocq-coq-lsp}/wasm-bin" ];
      };
      source = shared // {
        name = "Rocq";
        version = "${rocqVersion}, coq-lsp ${version}";
        description = "Rocq ${rocqVersion} (formerly Coq), checked in your browser by coq-lsp's WebAssembly build: step through a proof and see its goals, the messages of Compute, Check and Print, and errors.";
        aliases = [
          "coq"
          "v"
        ];
        workers = [
          {
            id = "rocq";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "wasm";
                entry = "worker.js";
                files = [ "worker.js" ] ++ map (f: "wasm-bin/${f}") wasmFiles ++ added.files [ ".pack" ];
                policy = "wasm";
                # Stepping, what is still checked, the lines in view and a name's detail
                # (the framework's D95).
                features = [
                  "checking"
                  "inspect"
                  "steps"
                  "viewRange"
                ];
              }
            ];
          }
        ];
        # The package's own code, coq-lsp, HOL Light's code in Rocq's micromega plugin, and the
        # grammar (MIT).
        license = "(MIT OR Apache-2.0) AND LGPL-2.1-or-later AND LicenseRef-HOL-Light AND MIT AND ISC";
      };
      src = pkgs.runCommand "playground-rocq-files" { } ''
        mkdir -p $out/examples
        cp ${rocq-worker}/worker.js $out/
        cp -r ${rocq-coq-lsp}/wasm-bin $out/
        cp ${rocq-coq-lsp}/{coq-lsp,fflate,sos}.LICENSE.txt ${rocq-coq-lsp}/rocq.tmLanguage.json \
          ${rocq-coq-lsp}/rocq.tmLanguage.LICENSE.txt $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/rocq.nix";
            parts = [
              {
                name = "coq-lsp ${version}, its web worker";
                licence = "LGPL-2.1-or-later";
                url = "https://github.com/ejgallego/coq-lsp/tree/${version}+9.1";
              }
              {
                name = "Rocq ${rocqVersion} and its library";
                licence = "LGPL-2.1-only";
                url = "https://github.com/rocq-prover/rocq/archive/refs/tags/V${rocqVersion}.tar.gz";
              }
              {
                name = "OCaml 4.12's bytecode runtime";
                licence = "LGPL-2.1-only with OCaml's linking exception";
                url = "https://github.com/ocaml/ocaml/archive/refs/tags/4.12.0.tar.gz";
              }
            ];
          }
        } $out/rocq.SOURCE.txt
        cp ${root + "/examples"}/* $out/examples/
        cp -r ${added.built}/. $out/
      '';
    in
    cp.mkLanguage pkgs {
      id = "rocq";
      # core-fs.zip (coq-lsp's file system, Stdlib) is 67 MiB: assemble stores it in parts
      # (the framework's packages/build/assemble.ts), which the host joins.
      inherit src source;
    }
    // {
      libraries = added.built;
    };
in
{
  flake.engines.rocq = cp.mkEngine "rocq" mkPackage;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      rocq = mkPackage pkgs { };

      vsix = pkgs.fetchurl {
        url = "https://open-vsx.org/api/ejgallego/coq-lsp/${version}/file/ejgallego.coq-lsp-${version}.vsix";
        hash = "sha256-OfaCt7opJQmWnlMn/1oFOx9oJmeEx8fjOlbhxjhhh3M=";
      };
      fflate = pkgs.fetchurl {
        url = "https://raw.githubusercontent.com/101arrowz/fflate/v0.8.2/LICENSE";
        hash = "sha256-gF9ssou4ttOgut2DyTvM2WcfoBo7S5K3BCsHQzJawkM=";
      };
    in
    {
      toolchains.coq-lsp = {
        source = "https://github.com/ejgallego/coq-lsp";
        languages = [ "rocq" ];
        version = version;
        tag = "*+9.1";
      };

      packages = {
        inherit rocq;

        rocq-coq-lsp =
          pkgs.runCommand "rocq-coq-lsp-${version}"
            {
              nativeBuildInputs = [
                pkgs.unzip
                pkgs.python3
              ];
            }
            ''
              unzip -q ${vsix} 'extension/*' -d vsix
              ext=vsix/extension
              mkdir -p $out/wasm-bin
              cp -r $ext/wasm-bin/. $out/wasm-bin/
              chmod -R u+w $out
              python3 -I ${root + "/repack.py"} $ext/wasm-bin/core-fs.zip $out/wasm-bin/core-fs.zip
              cp $ext/LICENSE.txt $out/coq-lsp.LICENSE.txt
              cp ${fflate} $out/fflate.LICENSE.txt
              cp ${pkgs.rocqPackages_9_1.rocq-core.src}/plugins/micromega/LICENSE.sos $out/sos.LICENSE.txt
              cp $ext/syntaxes/coq.json $out/rocq.tmLanguage.json
              cp $ext/License-vscoq.text $out/rocq.tmLanguage.LICENSE.txt
            '';

        rocq-worker = config.npmTask {
          name = "rocq-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            ../../languages/_remote/messages.ts
            ../../languages/libraries.ts
            ../../languages/pack.ts
          ];
          script = "node languages/rocq/build.ts $TMPDIR/worker";
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        rocq-conformance = cp.checkLanguage pkgs rocq {
          diagnostic.text = "Definition x : nat := true.\n";
          hover = {
            text = "Definition x : nat := 0.\nCheck x.\n";
            line = 1;
            character = 6;
            contains = "nat";
          };
          completion = {
            text = "Definition x := 1.\nCheck x.\n";
            line = 1;
            character = 7;
            label = "x";
          };
          patienceMs = 120000;
        };
        rocq-examples = config.npmTask {
          name = "rocq-examples";
          full = true;
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            ../../languages/_remote/messages.ts
            ../../tests/remote.ts
          ];
          script = "node languages/rocq/verify.ts ${rocq}";
        };

        rocq-libraries = import ./_libraries-check.nix { inherit config lib pkgs; } (
          import ./_rocq/case.nix { inherit lib; } {
            language = "rocq";
            engine = self.engines.rocq pkgs;
            published = "coq-record-update";
            roots = [
              "Stdlib"
              "RecordUpdate"
              "Swap"
              "Mine"
            ];
          }
          // {
            refused = [
              {
                package = self.engines.rocq pkgs { libraries = [ "mathcomp-boot" ]; };
                message = "elpi (which hierarchy-builder needs): it has an OCaml plugin ";
              }
              {
                package = self.engines.rocq pkgs { sources.Wrong = root + "/fixtures/Wrong.v"; };
                message = "Wrong: Wrong.v:2:8: ";
              }
            ];
          }
        );
      };
    };
}
