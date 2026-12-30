# The Python language package (languages/python, the framework's docs/plan.md D21, D28; L28):
#
#   engines.python pkgs { id ? "python"; name ? ; aliases ? ; libraries ? [ ]; }
#                             the package with Pyodide's own wheels of `libraries'
#                             (names in Pyodide's lock, `pillow' or `Pillow') and
#                             of their dependencies, which a program installs by
#                             importing them (L28)
#   packages.python           the package directory: manifest.json, the two
#                             workers, Pyodide, ty, Shiki's Python grammar and
#                             the examples, with their licences
#   packages.python-workers   lsp.js and run.js, the two workers bundled
#   packages.python-pyodide   the files of Pyodide's core release the run worker
#                             needs (pyodide.mjs, pyodide.asm.mjs, ...), the
#                             library's zip with its files stored (L95); its
#                             output `lock' is the release's pyodide-lock.json
#   packages.python-turtle    the module `turtle' as an archive that a program installs by
#                             importing it: CPython's turtle.py on a canvas that becomes an SVG,
#                             and X.Org's names of colours (languages/python/turtle_svg.py, L170)
#   packages.python-ty-wasm, python-ty-glue
#                             ty built to WebAssembly (_python/ty.nix)
#   packages.python-grammar   the grammar, from Shiki, with a few rules in a form
#                             that the framework compiles (L73)
#   packages.python-licenses  the licences of Pyodide, CPython, ty and what
#                             they link, which travel with the package
#   checks.python-conformance the conformance kit: a diagnostic, hover,
#                             completion, a signature, a definition and an
#                             inlay hint, every example, cancellation
#   checks.python-editor      go to definition, into the standard library too,
#                             references, rename, formatting and quick fixes
#                             (languages/python/editor.check.ts)
#   checks.python-input       a stdin line and an argument reach the program; one
#                             without input asks for each line, and other
#                             programs run meanwhile
#                             (languages/python/input.check.ts)
#   checks.python-modules     a run leaves the standard library's modules
#                             loaded and forgets the program's own; what a
#                             program is told that asks for a library or a
#                             network
#                             (languages/python/modules.check.ts)
#   checks.python-listings    the bytecode and the syntax tree, and the parts of
#                             the program that they lead to
#                             (languages/python/listings.check.ts, L119)
#   checks.python-steps       the steps of a program, with what each changed, and
#                             of one without an end
#                             (languages/python/steps.check.ts, L141)
#   checks.python-session     what the runs of one session share, what is kept
#                             from the others, Stop, a time limit and a crash
#                             in a session, 200 runs with level memory; what
#                             `sys.stdout' has, what runs at a program's end,
#                             and a time zone
#                             (languages/python/session.check.ts, L66)
#   checks.python-tests       what `check' says of a page's tests that pass,
#                             fail, raise, never end or do not compile
#                             (languages/python/tests.check.ts, L67)
#   checks.python-files       a program and its editor see the files beside
#                             the code: modules, texts, errors in one, a session
#                             (languages/python/files.check.ts, L91)
#   checks.python-packages    numpy, Pillow and matplotlib in a package that has
#                             them: a run imports each, a figure is an image, also
#                             in a session, ty knows them
#                             (languages/python/packages.check.ts)
#   checks.python-turtle      what a program draws with `turtle' is an image, each run and each cell
#                             of a session has its own, and the editor and Steps know the module
#                             (languages/python/turtle.check.ts, L170)
#   checks.python-package-licences
#                             each licence that the wheels of python and
#                             python-packages add has its text in the package:
#                             the wheel's own files, or a notice of licenses/
#                             (_python/notices.nix)
#   checks.python-pyodide-lock
#                             languages/python/vendor/pyodide-lock.json is the
#                             release's own
#   packages.python-packages  the package with numpy, Pillow and matplotlib,
#                             id python-packages: checks.python-packages' and
#                             the browser tests' (`e2ePackages')
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   ty, Astral's type checker and language server, built to WebAssembly
#         from the ruff monorepo at a release tag: diagnostics, hover and
#         completion. Its typeshed is built in, so the package ships nothing
#         else for the standard library; the Python files of the packages
#         that carry types are site-packages.json (_python/site-packages.py).
#   run   Pyodide 314.0.8 (CPython 3.14.2 on WebAssembly), loaded fully offline
#         from the package's own files: no package index. The standard library,
#         and in packages/ the wheels of `libraries' and of tzdata, the time zones
#         for `zoneinfo', which Pyodide's
#         `loadPackagesFromImports' installs against the package's lock file
#         (the release's, cut to those wheels, and `turtle'). Its loader is an ES module and
#         the worker is classic, so it is imported dynamically by its package URL.
# Two, not one, so that a program that never ends restarts the runner and not
# the editor's diagnostics.
#
# Pinned: Pyodide's `pyodide-core` release tarball (MPL-2.0; CPython is under
# the PSF licence), each wheel by the sha256 its lock file records (fetched
# from Pyodide's CDN, jsDelivr), the ruff tag and every crate by the
# checksum in its Cargo.lock (ty is MIT), and wasm-bindgen's tool by version.
# Moving Pyodide or ty is a decision: edit the versions in _python/package.nix,
# which makes the package, and the hashes here, copy
# the release's pyodide-lock.json to languages/python/vendor/, and set the
# wasm-bindgen version in _python/ty.nix to what Cargo.lock names.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/python;
  tests = import ./_tests.nix;
  files = import ./_files.nix;

  inherit (import ./_python/package.nix { inherit lib self cp; })
    mkPackage
    pyodideVersion
    pythonVersion
    ruffVersion
    turtleFile
    ;
in
{
  flake.engines.python = cp.mkEngine "python" (
    pkgs:
    {
      libraries ? [ ],
    }:
    mkPackage pkgs { inherit libraries; }
  );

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
      python = mkPackage pkgs { };
      # The browser tests' package with packages (`e2ePackages'), and python-packages' subject.
      python-packages = self.engines.python pkgs {
        id = "python-packages";
        name = "Python with numpy, Pillow and matplotlib";
        aliases = [ ];
        libraries = [
          "numpy"
          "Pillow"
          "matplotlib"
        ];
      };
    in
    {
      toolchains.pyodide = {
        source = "https://github.com/pyodide/pyodide";
        languages = [ "python" ];
        version = pyodideVersion;
        tag = "*";
      };
      # The type checker ty is built from the repository of Ruff.
      toolchains.ruff = {
        source = "https://github.com/astral-sh/ruff";
        languages = [ "python" ];
        version = ruffVersion;
        tag = "*";
      };

      packages = {
        python-ty-wasm = ty.ty-wasm;
        python-ty-glue = ty.ty-glue;
        python-ty-notices = ty.ty-notices;

        # The files of the core release that Pyodide loads in a browser, and its lock file
        # (`lock'), which the package ships cut to the site's packages.
        python-pyodide =
          pkgs.runCommand "pyodide-core-${pyodideVersion}"
            {
              nativeBuildInputs = [
                pkgs.bzip2
                pkgs.python3
              ];
              outputs = [
                "out"
                "lock"
              ];
            }
            ''
              mkdir unpacked $out
              tar xjf ${
                pkgs.fetchurl {
                  url = "https://github.com/pyodide/pyodide/releases/download/${pyodideVersion}/pyodide-core-${pyodideVersion}.tar.bz2";
                  hash = "sha256-/z5fnZvI6Y/zC5lRVTX8JNN1mU9HqXjGGXXWU+Fiyjc=";
                }
              } -C unpacked
              cd unpacked/pyodide
              cp pyodide.mjs pyodide.asm.mjs pyodide.asm.wasm $out/
              python3 -I ${./_stored-zip.py} python_stdlib.zip $out/python_stdlib.zip
              cp pyodide-lock.json $lock
            '';

        # turtle.py names tkinter in two lines, and turtle_svg.py stands in for it.
        python-turtle =
          pkgs.runCommand turtleFile
            {
              nativeBuildInputs = [ pkgs.python3 ];
            }
            ''
              substitute ${
                pkgs.fetchurl {
                  url = "https://raw.githubusercontent.com/python/cpython/v${pythonVersion}/Lib/turtle.py";
                  hash = "sha256-YHTmPCqraZhBjlWw68dMimTCgTqMB54SoPvujd8sE8U=";
                }
              } turtle.py \
                --replace-fail $'\nimport tkinter as TK\n' $'\nclass TK: Frame = Canvas = Tk = object\n' \
                --replace-fail $'\nfrom tkinter import simpledialog\n' $'\n'
              if grep -n '^ *\(import\|from\) *tkinter' turtle.py; then
                echo "turtle.py needs tkinter in another line too" >&2
                exit 1
              fi
              cat ${root + "/turtle_svg.py"} >> turtle.py
              tar xf ${pkgs.xorg-rgb.src} --strip-components 1 --wildcards '*/rgb.txt'
              mv rgb.txt turtle-colors.txt
              touch -d 1980-01-02 turtle.py turtle-colors.txt
              python3 -I -m zipfile -c packed.zip turtle.py turtle-colors.txt
              python3 -I ${./_stored-zip.py} packed.zip $out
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
          tar xOf ${pkgs.xorg-rgb.src} --wildcards '*/COPYING' > $out/turtle-colors.LICENSE
          cp ${ty.src}/LICENSE $out/ty.LICENSE
          cp ${ty.src}/crates/ty_vendored/vendor/typeshed/LICENSE $out/typeshed.LICENSE
          cp ${ty.ty-notices}/* $out/
          cp ${import ./_python/interpreter.nix { inherit pkgs pythonVersion; }}/* $out/
        '';

        python-grammar = config.npmTask {
          name = "python-grammar";
          sources = config.fileSets.npm;
          files = [
            ../../languages/grammar-rules.ts
            (root + "/grammar.ts")
            (root + "/grammar-rules.ts")
          ];
          script = "node languages/python/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        python-workers = config.npmTask {
          name = "python-workers";
          files = [
            tests.shared
            files.shared
            ../../languages/ended.ts
            ../../languages/frames.ts
            ../../languages/last-run.ts
            ../../languages/libraries.ts
            ../../languages/library-text.ts
            ../../languages/show.ts
            ../../languages/trace.ts
            (lib.fileset.fileFilter (
              f: (f.hasExt "ts" || f.hasExt "py") && !lib.hasSuffix ".test.ts" f.name
            ) root)
          ];
          script = "node languages/python/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        inherit python python-packages;
      };

      e2ePackages = [ python-packages ];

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
          signatureHelp = {
            text = "def greet(name, times=1): ...\ngreet('a', 2)\n";
            line = 1;
            character = 11;
            contains = "times=1";
          };
          definition = {
            text = "def greet(name): ...\ngreet('a')\n";
            line = 1;
            character = 2;
            target = {
              line = 0;
              character = 4;
            };
          };
          inlayHints = {
            text = "xs = [1, 2]\n";
            contains = "list[int]";
          };
          documentContext = {
            prelude = "import math";
            text = "from shapes.round import area\n\nprint(area(2.0), math.pi)\n";
            files = [
              {
                name = "shapes/round.py";
                text = "import math\n\n\ndef area(r: float) -> float:\n    return math.pi * r**2\n";
              }
            ];
          };
          waits.text = ''
            import asyncio
            print("one")
            await asyncio.sleep(0.1)
            print("two")
          '';
        };

        python-editor = config.npmTask {
          name = "python-editor";
          full = true;
          files = [ (root + "/editor.check.ts") ];
          script = "node languages/python/editor.check.ts ${python}";
        };

        python-input = config.npmTask {
          name = "python-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/python/input.check.ts ${python}";
        };

        python-tests = tests.check config {
          id = "python";
          package = python;
        };

        python-files = files.check config {
          id = "python";
          package = python;
        };

        python-modules = config.npmTask {
          name = "python-modules";
          full = true;
          files = [ (root + "/modules.check.ts") ];
          script = "node languages/python/modules.check.ts ${python}";
        };

        python-listings = config.npmTask {
          name = "python-listings";
          full = true;
          files = [ (root + "/listings.check.ts") ];
          script = "node languages/python/listings.check.ts ${python}";
        };

        python-steps = config.npmTask {
          name = "python-steps";
          full = true;
          files = [
            (root + "/steps.check.ts")
            ../../languages/trace.ts
          ];
          script = "node languages/python/steps.check.ts ${python}";
        };

        python-session = config.npmTask {
          name = "python-session";
          full = true;
          files = [
            (root + "/session.check.ts")
            ../../languages/sessions.ts
          ];
          script = "node languages/python/session.check.ts ${python}";
        };

        python-packages = config.npmTask {
          name = "python-packages";
          full = true;
          files = [ (root + "/packages.check.ts") ];
          script = "node languages/python/packages.check.ts ${python-packages}";
          # For the binary cache (modules/dev/cache.nix), another site beside it.
          passthru.sites = [
            python-packages
            (self.engines.python pkgs { libraries = [ "sympy" ]; })
          ];
        };

        python-turtle = config.npmTask {
          name = "python-turtle";
          full = true;
          files = [
            (root + "/turtle.check.ts")
            ../../languages/trace.ts
          ];
          script = "node languages/python/turtle.check.ts ${python}";
        };

        # Each licence the wheels add has its text in the package (_python/licences.py).
        python-package-licences =
          pkgs.runCommand "check-python-package-licences" { nativeBuildInputs = [ pkgs.python3 ]; }
            ''
              python3 -I ${./_python/licences.py} check ${python}
              python3 -I ${./_python/licences.py} check ${python-packages}
              touch $out
            '';

        # Packages resolve against the release's own lock file.
        python-pyodide-lock = pkgs.runCommand "check-python-pyodide-lock" { } ''
          cmp ${config.packages.python-pyodide.lock} ${root + "/vendor/pyodide-lock.json"} || {
            echo "languages/python/vendor/pyodide-lock.json is not pyodide-lock.json of Pyodide ${pyodideVersion}: copy it from the release" >&2
            exit 1
          }
          touch $out
        '';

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
