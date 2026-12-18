# The Python language package (languages/python, the framework's docs/plan.md D21, D28):
#
#   packages.python           the package directory: manifest.json, the two
#                             workers, Pyodide, ty, Shiki's Python grammar and
#                             the examples, with their licences
#   packages.python-workers   lsp.js and run.js, the two workers bundled
#   packages.python-pyodide   the files of Pyodide's core release the run worker
#                             needs (pyodide.mjs, pyodide.asm.mjs, ...)
#   packages.python-ty-wasm, python-ty-glue
#                             ty built to WebAssembly (_python/ty.nix)
#   packages.python-grammar   the grammar, from Shiki
#   packages.python-licenses  the licences of Pyodide, CPython and ty, which
#                             travel with the package
#   checks.python-conformance the conformance kit: a diagnostic, hover and
#                             completion, every example, cancellation
#   checks.python-examples    the examples again, as the kit does not count
#                             them separately
#   checks.python-input       a stdin line and an argument reach the program
#                             (languages/python/input.check.ts)
#   checks.python-modules     a run leaves the standard library's modules
#                             loaded and forgets the program's own
#                             (languages/python/modules.check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   ty, Astral's type checker and language server, built to WebAssembly
#         from the ruff monorepo at a release tag: diagnostics, hover and
#         completion. Its typeshed is built in, so the package ships nothing
#         else for the standard library.
#   run   Pyodide 314.0.8 (CPython 3.14.2 on WebAssembly), loaded fully offline
#         from the package's own files: no package index, so the standard
#         library only. Its loader is an ES module and the worker is classic,
#         so it is imported dynamically by its package URL.
# Two, not one, so that a program that never ends restarts the runner and not
# the editor's diagnostics.
#
# Pinned: Pyodide's `pyodide-core` release tarball (MPL-2.0; CPython is under
# the PSF licence), the ruff tag and every crate by the
# checksum in its Cargo.lock (ty is MIT), and wasm-bindgen's tool by version.
# Moving Pyodide or ty is a decision: edit the versions and hashes here, and
# the wasm-bindgen version in _python/ty.nix to what Cargo.lock names.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/python;

  pyodideVersion = "314.0.8";
  pythonVersion = "3.14.2";
  ruffVersion = "0.17.6";

  runOutput = {
    id = "run";
    title = "Output";
    triggers = [ "run" ];
    takes = [
      "stdin"
      "argv"
    ];
    kinds = [
      "text/x-ansi"
      "application/vnd.playground.diagnostics+json"
    ];
    timeoutMs = 20000;
  };

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        python-workers
        python-pyodide
        python-ty-glue
        python-grammar
        python-licenses
        ;
      source = {
        name = "Python";
        description = "Python 3.14, run by Pyodide and checked by ty, Astral's type checker, in your browser. The standard library only.";
        aliases = [
          "py"
          "python3"
        ];
        extensions = [
          ".py"
          ".pyi"
        ];
        version = "${pyodideVersion}-${ruffVersion}";
        grammar = {
          scopeName = "source.python";
          path = "python.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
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
          indentUnit = "    ";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [
              {
                runtime = "wasm";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "ty_wasm.js"
                  "ty_wasm_bg.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            variants = [
              {
                runtime = "wasm";
                entry = "run.js";
                files = [
                  "run.js"
                  "config.json"
                  "pyodide.mjs"
                  "pyodide.asm.mjs"
                  "pyodide.asm.wasm"
                  "python_stdlib.zip"
                  "pyodide-lock.json"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [ runOutput ];
        examples = [
          {
            name = "Hello, world";
            path = "examples/hello.py";
            expected = "examples/hello.expected";
          }
          {
            name = "A generator and f-strings";
            path = "examples/generator.py";
            expected = "examples/generator.expected";
          }
          {
            name = "An exception";
            path = "examples/error.py";
            expected = "examples/error.expected";
            status = "error";
          }
          {
            name = "Input and arguments";
            path = "examples/input.py";
            expected = "examples/input.expected";
          }
        ];
        # The package's own code (MIT OR Apache-2.0), Pyodide (MPL-2.0) and CPython (PSF-2.0),
        # ty and its crates (MIT, Apache-2.0 and the like), the grammar (MIT).
        license = "(MIT OR Apache-2.0) AND MPL-2.0 AND PSF-2.0 AND MIT AND Apache-2.0";
      };
      src = pkgs.runCommand "playground-python-files" { } ''
        mkdir -p $out/examples
        cp ${python-workers}/{lsp,run}.js $out/
        cp ${python-pyodide}/* $out/
        cp ${python-ty-glue}/{ty_wasm.js,ty_wasm_bg.wasm} $out/
        cp ${python-grammar}/python.tmLanguage.json ${python-grammar}/LICENSE.grammar $out/
        cp ${python-licenses}/* $out/
        cp ${pkgs.writeText "config.json" (builtins.toJSON { outputs = [ runOutput ]; })} $out/config.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "python";
      inherit src source;
    };
in
{
  flake.engines.python = cp.mkEngine "python" (pkgs: { }: mkPackage pkgs);

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      ty = import ./_python/ty.nix {
        inherit
          pkgs
          inputs
          ruffVersion
          cp
          ;
      };
      python = mkPackage pkgs;
    in
    {
      packages = {
        python-ty-wasm = ty.ty-wasm;
        python-ty-glue = ty.ty-glue;

        # The files of the core release that Pyodide loads in a browser.
        python-pyodide =
          let
            tarball = pkgs.fetchurl {
              url = "https://github.com/pyodide/pyodide/releases/download/${pyodideVersion}/pyodide-core-${pyodideVersion}.tar.bz2";
              hash = "sha256-/z5fnZvI6Y/zC5lRVTX8JNN1mU9HqXjGGXXWU+Fiyjc=";
            };
          in
          pkgs.runCommand "pyodide-core-${pyodideVersion}" { nativeBuildInputs = [ pkgs.bzip2 ]; } ''
            mkdir unpacked $out
            tar xjf ${tarball} -C unpacked
            cd unpacked/pyodide
            cp pyodide.mjs pyodide.asm.mjs pyodide.asm.wasm python_stdlib.zip pyodide-lock.json $out/
          '';

        # The licences that travel with the vendored files.
        python-licenses = pkgs.runCommand "python-licenses" { } ''
          mkdir $out
          cp ${
            pkgs.fetchurl {
              url = "https://raw.githubusercontent.com/pyodide/pyodide/${pyodideVersion}/LICENSE";
              hash = "sha256-HyVuytGSiAUQ6ErWBHTqt1iSGHhLmlC8fO7jTCuR8dU=";
            }
          } $out/pyodide.LICENSE
          cp ${
            pkgs.fetchurl {
              url = "https://raw.githubusercontent.com/python/cpython/v${pythonVersion}/LICENSE";
              hash = "sha256-sOJaeM/7Q/TZLei2HM+h8fmOy8IjMLVLUlHntroBAjE=";
            }
          } $out/cpython.LICENSE
          cp ${ty.src}/LICENSE $out/ty.LICENSE
        '';

        python-grammar = config.npmTask {
          name = "python-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/python/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        python-workers = config.npmTask {
          name = "python-workers";
          files = [
            (lib.fileset.fileFilter (
              f: (f.hasExt "ts" || f.hasExt "py") && !lib.hasSuffix ".test.ts" f.name
            ) root)
          ];
          script = "node languages/python/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        inherit python;
      };

      checks = {
        python-conformance = cp.checkLanguage pkgs python {
          diagnostic.text = ''x: int = "one"'' + "\n";
          hover = {
            text = ''greeting = "hi"'' + "\nprint(greeting)\n";
            line = 1;
            character = 2;
            contains = "print";
          };
          completion = {
            text = "import math\nmath.sq\n";
            line = 1;
            character = 7;
            label = "sqrt";
          };
        };
        python-examples = cp.checkLanguage pkgs python { };

        python-input = config.npmTask {
          name = "python-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/python/input.check.ts ${python}";
        };

        python-modules = config.npmTask {
          name = "python-modules";
          full = true;
          files = [ (root + "/modules.check.ts") ];
          script = "node languages/python/modules.check.ts ${python}";
        };

        # The lock file ty is vendored from is the release's own (_python/ty.nix).
        python-ty-lock = pkgs.runCommand "check-python-ty-lock" { } ''
          cmp ${ty.src}/Cargo.lock ${../../languages/python/ty.Cargo.lock} || {
            echo "languages/python/ty.Cargo.lock is not Cargo.lock of ruff ${ruffVersion}: copy it from the release" >&2
            exit 1
          }
          touch $out
        '';
      };
    };
}
