# The Rocq language package (languages/rocq, the framework's docs/plan.md D29):
#
#   packages.rocq             a package directory: manifest.json, the worker, coq-lsp's
#                             WebAssembly worker with its Stdlib, the grammar with its
#                             licences, and the examples
#   packages.rocq-worker      worker.js, the package's own worker (an adapter around
#                             coq-lsp's), bundled
#   packages.rocq-coq-lsp     the files of coq-lsp's WebAssembly worker, unpacked from the
#                             extension's .vsix, with the library repacked
#   checks.rocq-conformance   the conformance kit: a diagnostic, hover and completion,
#                             every example, cancellation, stepping
#   checks.rocq-examples      the examples again, as the kit does not count them separately
#
# One worker serves both `lsp` and `outputs`: coq-lsp checks documents in the worker's own
# memory, and a second worker would load Rocq and its library again. The package's
# worker.js loads coq-lsp's `wacoq_worker.js` (OCaml bytecode run by ocamlrun in
# WebAssembly: waCoq, from jsCoq) and drives it. It needs no SharedArrayBuffer: that only
# makes coq-lsp's interrupts work, and the host's timeout restarts the worker instead.
# It steps (the framework's D95): a sentence on or back, or to a place, by coq-lsp's
# sentences; what coq-lsp still checks is drawn beside the code; the goals are tagged
# text, each name's detail Rocq's `About` (languages/rocq/worker.ts).
#
# Pinned: the coq-lsp 0.2.4 extension (Rocq 9.1.0, OCaml 4.12 bytecode) from Open VSX, by
# the hash of the .vsix. It is the newest release with a web build there: the 0.2.5
# release on GitHub is source only. LGPL-2.1-or-later (GPL-3.0-or-later too, per file),
# which covers the worker, ocamlrun and the library; the grammar is vscoq's (MIT). The
# bundled worker also holds fflate and wasi-kernel (MIT), whose notices its bundler
# dropped.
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

  outputs = lib.importJSON (root + "/outputs.json");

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
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) rocq-worker rocq-coq-lsp;
      source = {
        name = "Rocq";
        inherit version;
        description = "Rocq ${rocqVersion} (formerly Coq), checked in your browser by coq-lsp's WebAssembly build: step through a proof and see its goals, the messages of Compute, Check and Print, and errors.";
        aliases = [
          "coq"
          "v"
        ];
        extensions = [ ".v" ];
        grammar = {
          scopeName = "source.coq";
          path = "rocq.tmLanguage.json";
        };
        editor = {
          comments.block = [
            "(*"
            "*)"
          ];
          brackets = [
            [
              "{"
              "}"
            ]
            [
              "["
              "]"
            ]
            [
              "("
              ")"
            ]
          ];
          indentUnit = "  ";
          wordChars = "'";
        };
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
                files = [ "worker.js" ] ++ map (f: "wasm-bin/${f}") wasmFiles;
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
        inherit outputs;
        examples = [
          {
            name = "A definition and Compute";
            path = "examples/hello.v";
            expected = "examples/hello.expected";
          }
          {
            name = "A proof by induction";
            path = "examples/induction.v";
            expected = "examples/induction.expected";
          }
          {
            name = "A proof that fails";
            path = "examples/error.v";
            expected = "examples/error.expected";
            status = "error";
          }
        ];
        # The package's own code, coq-lsp, and the grammar (MIT).
        license = "(MIT OR Apache-2.0) AND LGPL-2.1-or-later AND MIT";
      };
      src = pkgs.runCommand "playground-rocq-files" { } ''
        mkdir -p $out/examples
        cp ${rocq-worker}/worker.js $out/
        cp -r ${rocq-coq-lsp}/wasm-bin $out/
        cp ${rocq-coq-lsp}/coq-lsp.LICENSE.txt ${rocq-coq-lsp}/rocq.tmLanguage.json \
          ${rocq-coq-lsp}/rocq.tmLanguage.LICENSE.txt $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "rocq";
      # core-fs.zip (coq-lsp's file system, Stdlib) is 67 MiB: assemble stores it in parts
      # (the framework's packages/build/assemble.ts), which the host joins.
      inherit src source;
    };
in
{
  flake.engines.rocq = cp.mkEngine "rocq" (pkgs: { }: mkPackage pkgs);

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      rocq = mkPackage pkgs;

      vsix = pkgs.fetchurl {
        url = "https://open-vsx.org/api/ejgallego/coq-lsp/${version}/file/ejgallego.coq-lsp-${version}.vsix";
        hash = "sha256-OfaCt7opJQmWnlMn/1oFOx9oJmeEx8fjOlbhxjhhh3M=";
      };
    in
    {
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
              python3 -I ${root}/repack.py $ext/wasm-bin/core-fs.zip $out/wasm-bin/core-fs.zip
              cp $ext/LICENSE.txt $out/coq-lsp.LICENSE.txt
              cp $ext/syntaxes/coq.json $out/rocq.tmLanguage.json
              cp $ext/License-vscoq.text $out/rocq.tmLanguage.LICENSE.txt
            '';

        rocq-worker = config.npmTask {
          name = "rocq-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            (root + "/outputs.json")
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
        rocq-examples = cp.checkLanguage pkgs rocq { patienceMs = 120000; };
      };
    };
}
