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
# Moving Pyodide or ty is a decision: edit the versions and hashes here, copy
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

  pyodideVersion = "314.0.8";
  pythonVersion = "3.14.2";
  ruffVersion = "0.17.8";
  turtleFile = "turtle-${pythonVersion}.zip";

  # Pyodide's lock file, the release's own (checks.python-pyodide-lock), read when a site's
  # `libraries' are resolved: from this repository, as reading the fetched release at evaluation
  # time would import from a derivation.
  lock = lib.importJSON (root + "/vendor/pyodide-lock.json");

  # The licences of each package a site may name, checked against AGENTS.md rule 7 (L28), all of
  # which apply (AND): `ids', the wheel's own (its METADATA and the licence files it carries),
  # and `bundles', the libraries and fonts Pyodide's build put into it whose texts the wheel
  # lacks (_python/notices.nix: their texts ship in the package's licenses/). A package not
  # here is refused until its licence is checked and added.
  licences = {
    numpy.ids = [
      "BSD-3-Clause"
      "0BSD"
      "MIT"
      "Zlib"
      "CC0-1.0"
    ];
    # The CMU variant of HPND; FreeType, LibTIFF, libjpeg, zlib and libwebp are linked in
    # (`PIL.features').
    pillow = {
      ids = [ "MIT-CMU" ];
      bundles = [
        "freetype"
        "libtiff"
        "libjpeg"
        "zlib"
        "libwebp"
      ];
    };
    # matplotlib's licence agreement is PSF-2.0's text; the wheel carries the DejaVu
    # (Bitstream-Vera) and STIX (OFL-1.1) fonts' texts. FreeType, Qhull and Agg are linked in;
    # the BaKoMa fonts, the Computer Modern and Adobe metrics and Humor Sans (Pyodide's) ship
    # without their texts.
    matplotlib = {
      ids = [
        "PSF-2.0"
        "Bitstream-Vera"
        "OFL-1.1"
      ];
      bundles = [
        "freetype"
        "qhull"
        "agg"
        "bakoma"
        "knuth-ctan"
        "apafml"
        "humor-sans"
      ];
    };
    contourpy.ids = [ "BSD-3-Clause" ];
    cycler.ids = [ "BSD-3-Clause" ];
    fonttools.ids = [ "MIT" ];
    kiwisolver.ids = [ "BSD-3-Clause" ];
    # Apache-2.0 OR BSD-2-Clause: taken under Apache-2.0.
    packaging.ids = [ "Apache-2.0" ];
    pyparsing.ids = [ "MIT" ];
    python-dateutil.ids = [
      "Apache-2.0"
      "BSD-3-Clause"
    ];
    pytz.ids = [ "MIT" ];
    six.ids = [ "MIT" ];
    sympy.ids = [ "BSD-3-Clause" ];
    mpmath.ids = [ "BSD-3-Clause" ];
    tzdata.ids = [ "Apache-2.0" ];
  };

  # What the package's own files are under: its code (MIT OR Apache-2.0), Pyodide and hiwire (MPL-2.0),
  # CPython (PSF-2.0) and what it links (_python/interpreter.nix), ty and its crates (MIT, Apache-2.0,
  # MPL-2.0 and the like), the grammar (MIT), a turtle's names of colours (MIT, MIT-open-group).
  baseLicences = [
    "(MIT OR Apache-2.0)"
    "MPL-2.0"
    "PSF-2.0"
    "MIT"
    "MIT-open-group"
    "Apache-2.0"
    "Apache-2.0 WITH LLVM-exception"
    "BSD-2-Clause"
    "BSD-3-Clause"
    "bzip2-1.0.6"
    "CC0-1.0"
    "dtoa"
    "HPND"
    "SunPro"
    "Unicode-3.0"
    "Unicode-DFS-2016"
    "Zlib"
    "blessing"
    "LicenseRef-Public-Domain"
  ];

  # A package's name as the lock file holds it (PEP 503: `Pillow' is `pillow').
  normalize =
    name:
    lib.toLower (
      lib.concatMapStrings (p: if lib.isList p then "-" else p) (builtins.split "[-_.]+" name)
    );

  # The lock's entries of `names' and of every package they depend on, by name.
  resolve =
    names:
    let
      known =
        name:
        let
          key = normalize name;
        in
        if !(lock.packages ? ${key}) then
          throw "python: Pyodide ${pyodideVersion} has no package `${name}' (languages/python/vendor/pyodide-lock.json)"
        else if !(licences ? ${key}) then
          throw "python: the licence of `${key}' is not checked: add it to `licences' in modules/languages/python.nix once it meets AGENTS.md rule 7"
        else
          { inherit key; };
    in
    lib.sort lib.lessThan (
      map (e: e.key) (
        builtins.genericClosure {
          startSet = map known names;
          operator = { key }: map known lock.packages.${key}.depends;
        }
      )
    );

  runOutput = {
    id = "run";
    title = "Output";
    triggers = [ "run" ];
    session = true;
    takes = [
      "stdin"
      "argv"
    ];
    kinds = [
      "text/x-ansi"
      "application/vnd.playground.diagnostics+json"
      "image/svg+xml"
      "text/html"
    ];
    timeoutMs = 20000;
  };

  tests = import ./_tests.nix;
  files = import ./_files.nix;

  # Neither runs the program.
  listing = id: title: kind: {
    inherit id title;
    triggers = [ "change" ];
    kinds = [
      kind
      "application/vnd.playground.diagnostics+json"
    ];
    timeoutMs = 20000;
  };

  steps = import ./_steps.nix;

  outputs = [
    runOutput
    (steps.output {
      inherit (runOutput) takes timeoutMs;
      # A figure that a step shows.
      kinds = [ "image/svg+xml" ];
    })
    (tests.output 20000)
    (listing "bytecode" "Bytecode" "application/vnd.playground.code+json")
    (listing "tree" "Syntax tree" "application/vnd.playground.tree+json")
  ];

  mkPackage =
    pkgs: packages:
    let
      system = pkgs.stdenv.hostPlatform.system;
      chosen = resolve packages;
      # The time zones are in every package: the standard library's `zoneinfo' reads them from `tzdata'.
      shipped = lib.unique (chosen ++ [ "tzdata" ]);
      entries = map (name: lock.packages.${name}) shipped;
      wheels = map (
        entry:
        pkgs.fetchurl {
          url = "https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/${entry.file_name}";
          inherit (entry) sha256;
        }
      ) entries;
      # A wheel comes when a program imports its package (D189): `loadPackagesFromImports` asks for it
      # through the world's `fetch`, and a download that failed is asked for again at the next run.
      wheelFiles = map (file: {
        path = "packages/${file}";
        lazy = true;
      }) (map (entry: entry.file_name) entries ++ [ turtleFile ]);
      # What Pyodide may install: these wheels and `turtle', nothing it would have to fetch from elsewhere.
      # A program that imports `zoneinfo' gets `tzdata'. `turtle' is built here, and its hash comes below.
      packageLock = pkgs.writeText "pyodide-lock.json" (
        builtins.toJSON {
          inherit (lock) info;
          packages = lib.getAttrs shipped lock.packages // {
            tzdata = lock.packages.tzdata // {
              imports = lock.packages.tzdata.imports ++ [ "zoneinfo" ];
            };
            turtle = {
              name = "turtle";
              version = pythonVersion;
              file_name = turtleFile;
              sha256 = "@turtle@";
              imports = [ "turtle" ];
              depends = [ ];
              install_dir = "site";
              package_type = "package";
              unvendored_tests = false;
            };
          };
        }
      );
      # The site's choice by the names that a program imports, for the message about another
      # (languages/python/site.ts). matplotlib has more modules than the one of its name.
      added = pkgs.writeText "libraries.json" (
        builtins.toJSON (
          map (
            key:
            let
              inherit (lock.packages.${key}) name imports;
            in
            {
              inherit name;
              modules = if lib.elem key imports then [ key ] else imports;
            }
          ) (lib.unique (map normalize packages))
        )
      );
      sitePackages = pkgs.runCommand "python-site-packages" { nativeBuildInputs = [ pkgs.python3 ]; } ''
        python3 -I ${./_python/site-packages.py} $out ${lib.escapeShellArgs wheels}
      '';
      runVariant = {
        runtime = "wasm";
        entry = "run.js";
        files = [
          "run.js"
          "pyodide.mjs"
          "pyodide.asm.mjs"
          "pyodide.asm.wasm"
          "python_stdlib.zip"
          "pyodide-lock.json"
          "libraries.json"
        ]
        ++ wheelFiles;
        policy = "wasm";
      };
      notices = import ./_python/notices.nix { inherit pkgs; };
      bundled = lib.unique (lib.concatMap (name: licences.${name}.bundles or [ ]) chosen);
      # Every licence that applies, the package's own first.
      expression = lib.concatStringsSep " AND " (
        lib.unique (
          baseLicences
          ++ lib.concatMap (name: licences.${name}.ids) shipped
          ++ lib.concatMap (name: notices.${name}.ids) bundled
        )
      );
      # Which file holds the text of each licence the wheels add: a wheel's own licence files,
      # or a notice of licenses/ (_python/licences.py writes licenses/index.json).
      licenceSpec = pkgs.writeText "licences.json" (
        builtins.toJSON {
          inherit expression;
          base = baseLicences;
          wheels = lib.listToAttrs (
            map (name: {
              name = lock.packages.${name}.file_name;
              value = licences.${name}.ids;
            }) shipped
          );
          notices = lib.genAttrs bundled (name: notices.${name}.ids);
        }
      );
      inherit (self.packages.${system})
        python-workers
        python-pyodide
        python-turtle
        python-ty-glue
        python-ty-notices
        python-grammar
        python-licenses
        ;
      source = {
        name = "Python";
        # 490 of the 500 characters it may have, with the longest list of packages.
        description =
          "Python 3.14, run by Pyodide and checked by ty, Astral's type checker, in your browser. "
          + (
            if chosen == [ ] then
              "The standard library only."
            else
              "The standard library, ${
                import ./_listed.nix { inherit lib; } (
                  map (name: "${lock.packages.${name}.name} ${lock.packages.${name}.version}") (
                    lib.unique (map normalize packages)
                  )
                )
              } and their dependencies."
          )
          + " Threads, processes, the network and tkinter do not exist there; files are in memory, and gone after the run. It imports and opens the files beside the code.";
        aliases = [
          "py"
          "python3"
        ];
        extensions = [
          ".py"
          ".pyi"
        ];
        readsFiles = true;
        version = "${pythonVersion}, Pyodide ${pyodideVersion}, ty (Ruff ${ruffVersion})";
        grammar = {
          scopeName = "source.python";
          path = "python.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
          quotes = [
            "\""
            "'"
          ];
          indentAfter = [ ":" ];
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
                  "libraries.json"
                ]
                ++ lib.optional (chosen != [ ]) "site-packages.json";
                policy = "wasm";
              }
            ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            # The same worker twice: where the browser can suspend a program (JSPI), it asks the
            # reader for a line; elsewhere the page says that it cannot.
            variants = [
              (
                runVariant
                // {
                  probes = [ "jspi" ];
                  features = [ "input" ];
                }
              )
              runVariant
            ];
          }
        ];
        inherit outputs;
        inherit (steps) groups;
        examples = [
          {
            name = "A hedgehog, drawn with a turtle";
            path = "examples/turtle.py";
          }
          {
            name = "How soon two people share a birthday";
            path = "examples/birthdays.py";
            expected = "examples/birthdays.expected";
          }
          {
            name = "Why a tablet every 8 hours: a generator";
            path = "examples/dose.py";
            expected = "examples/dose.expected";
          }
          {
            name = "What date is next Friday? With match";
            path = "examples/dates.py";
            expected = "examples/dates.expected";
          }
        ]
        ++ lib.optional (lib.elem "matplotlib" shipped) {
          name = "When it is dry in Rome: a chart with matplotlib";
          path = "examples/climate.py";
        }
        ++ [
          {
            name = "An exception: a text and a number";
            path = "examples/error.py";
            expected = "examples/error.expected";
            status = "error";
          }
          {
            name = "Input: a quiz on capitals";
            path = "examples/input.py";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
          {
            name = "Files: how long you slept";
            path = "examples/files.py";
            expected = "examples/files.expected";
            files = [
              {
                path = "nights.py";
                source = "examples/nights.py";
              }
              {
                path = "sleep.csv";
                source = "examples/sleep.csv";
              }
            ];
          }
          (tests.example "py")
        ];
        # The whole expression: the manifest's `license' holds up to 1024 characters (the
        # framework's `MAX_LICENSE_LENGTH'), and the framework refuses a longer one.
        license = expression;
      };
      src = pkgs.runCommand "playground-python-files" { nativeBuildInputs = [ pkgs.python3 ]; } ''
        mkdir -p $out/examples
        cp ${python-workers}/{lsp,run}.js $out/
        cp ${python-pyodide}/* $out/
        substitute ${packageLock} $out/pyodide-lock.json \
          --replace-fail @turtle@ "$(sha256sum < ${python-turtle} | cut -d ' ' -f 1)"
        cp ${added} $out/libraries.json
        cp ${python-ty-glue}/{ty_wasm.js,ty_wasm_bg.wasm} $out/
        cp ${python-grammar}/python.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "python" ])} $out/LICENSE.grammar
        cp ${python-licenses}/* $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/python.nix";
            parts = [
              {
                name = "Pyodide ${pyodideVersion}";
                licence = "MPL-2.0";
                url = "https://github.com/pyodide/pyodide/archive/refs/tags/${pyodideVersion}.tar.gz";
              }
              {
                name = "hiwire, in Pyodide";
                licence = "MPL-2.0";
                url = "https://github.com/pyodide/hiwire/archive/6a1e67280a15d929ebeceee54a6358c9c8d5f697.tar.gz";
              }
            ];
            crates = python-ty-notices;
          }
        } $out/python.SOURCE.txt
        cp ${root}/examples/* $out/examples/
        mkdir $out/packages $out/licenses
        cp ${python-turtle} $out/packages/${turtleFile}
        ${lib.concatMapStringsSep "\n" ({ wheel, entry }: "cp ${wheel} $out/packages/${entry.file_name}") (
          lib.zipListsWith (wheel: entry: { inherit wheel entry; }) wheels entries
        )}
        ${lib.optionalString (chosen != [ ]) "cp ${sitePackages} $out/site-packages.json"}
        ${lib.concatMapStringsSep "\n" (
          name: "cp ${notices.${name}.text} $out/licenses/${name}.txt"
        ) bundled}
        python3 -I ${./_python/licences.py} write ${licenceSpec} $out
      '';
    in
    cp.mkLanguage pkgs {
      id = "python";
      inherit src source;
    };
in
{
  flake.engines.python = cp.mkEngine "python" (
    pkgs:
    {
      libraries ? [ ],
    }:
    mkPackage pkgs libraries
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
      python = mkPackage pkgs [ ];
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
