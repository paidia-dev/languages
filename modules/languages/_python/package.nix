# How a Python package is made, for python.nix and for the packages that are Python with a library which Pyodide
# has no wheel of (python-manim.nix):
#
#   import ./_python/package.nix { inherit lib self cp; }  ->
#     pyodideVersion, pythonVersion, ruffVersion, turtleFile
#         what python.nix builds the parts of a package from
#     mkPackage pkgs { libraries ? [ ]; more ? { }; }
#         a package directory. `libraries' are names in Pyodide's lock (L28). `more' is what makes it another
#         package than Python's (L171), each part as it may be left out:
#           id, source    the package's id, and the fields of its manifest that are not Python's
#           depends       names in Pyodide's lock that it has beside `libraries'
#           wheels        by name { version, file, wheel, imports, depends, ids }: other wheels, each with the name
#                         of its file, the modules that a program imports, the wheels it needs and its licences,
#                         none for one that this repository writes
#           modules       [ { name, modules } ]: what is there to import from them, for the messages about a
#                         library that is not there
#           notices       as _python/notices.nix: texts that a wheel lacks
#           kinds         what a run shows beside what Python's does
#           files, examples   directories: of files for the package, and of its examples
#           parts, module     for `<id>.SOURCE.txt' (_source.nix)
{
  lib,
  self,
  cp,
}:
let
  root = ../../../languages/python;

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
    typing-extensions.ids = [ "PSF-2.0" ];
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
          throw "python: the licence of `${key}' is not checked: add it to `licences' in modules/languages/_python/package.nix once it meets AGENTS.md rule 7"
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

  tests = import ../_tests.nix;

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

  steps = import ../_steps.nix;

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
    pkgs:
    {
      libraries ? [ ],
      more ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit
        (
          {
            id = "python";
            depends = [ ];
            modules = [ ];
            kinds = [ ];
            examples = root + "/examples";
            parts = [ ];
            module = "modules/languages/python.nix";
          }
          // more
        )
        id
        depends
        modules
        kinds
        examples
        parts
        module
        ;
      own = more.wheels or { };
      packages = libraries ++ depends;
      chosen = resolve packages;
      # The time zones are in every package: the standard library's `zoneinfo' reads them from `tzdata'.
      shipped = lib.unique (chosen ++ [ "tzdata" ]);
      # Each wheel by the name of its file: Pyodide's, and those of `more'.
      wheels =
        lib.listToAttrs (
          map (
            name:
            let
              entry = lock.packages.${name};
            in
            lib.nameValuePair entry.file_name (
              pkgs.fetchurl {
                url = "https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/${entry.file_name}";
                inherit (entry) sha256;
              }
            )
          ) shipped
        )
        // lib.mapAttrs' (_: wheel: lib.nameValuePair wheel.file wheel.wheel) own;
      # What every program of this package imports comes with the engine, so that the size on Run says it.
      first =
        map (name: lock.packages.${name}.file_name) (resolve depends)
        ++ lib.mapAttrsToList (_: wheel: wheel.file) own;
      # Any other wheel comes when a program imports its package (D189): `loadPackagesFromImports` asks for it
      # through the world's `fetch`, and a download that failed is asked for again at the next run.
      wheelFiles = map (file: {
        path = "packages/${file}";
        lazy = !lib.elem file first;
      }) (lib.attrNames wheels ++ [ turtleFile ]);
      # The lock's entry of a wheel that is not Pyodide's. One may be built here, so its hash comes below.
      entryOf = name: wheel: {
        inherit name;
        inherit (wheel) version imports depends;
        file_name = wheel.file;
        sha256 = "@${name}@";
        install_dir = "site";
        package_type = "package";
        unvendored_tests = false;
      };
      entries = lib.mapAttrs entryOf (
        own
        // {
          turtle = {
            version = pythonVersion;
            file = turtleFile;
            wheel = python-turtle;
            imports = [ "turtle" ];
            depends = [ ];
          };
        }
      );
      # What Pyodide may install: these wheels and `turtle', nothing it would have to fetch from elsewhere.
      # A program that imports `zoneinfo' gets `tzdata'.
      packageLock = pkgs.writeText "pyodide-lock.json" (
        builtins.toJSON {
          inherit (lock) info;
          packages =
            lib.getAttrs shipped lock.packages
            // {
              tzdata = lock.packages.tzdata // {
                imports = lock.packages.tzdata.imports ++ [ "zoneinfo" ];
              };
            }
            // entries;
        }
      );
      # The site's choice by the names that a program imports, for the message about another
      # (languages/python/site.ts). matplotlib has more modules than the one of its name.
      added = pkgs.writeText "libraries.json" (
        builtins.toJSON (
          modules
          ++ map (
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
        python3 -I ${./site-packages.py} $out ${lib.escapeShellArgs (lib.attrValues wheels)}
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
      notices = import ./notices.nix { inherit pkgs; } // more.notices or { };
      bundled =
        lib.unique (lib.concatMap (name: licences.${name}.bundles or [ ]) chosen)
        ++ lib.attrNames (more.notices or { });
      # Every licence that applies, the package's own first.
      expression = lib.concatStringsSep " AND " (
        lib.unique (
          baseLicences
          ++ lib.concatMap (name: licences.${name}.ids) shipped
          ++ lib.concatMap (wheel: wheel.ids) (lib.attrValues own)
          ++ lib.concatMap (name: notices.${name}.ids) bundled
        )
      );
      # Which file holds the text of each licence the wheels add: a wheel's own licence files,
      # or a notice of licenses/ (_python/licences.py writes licenses/index.json).
      licenceSpec = pkgs.writeText "licences.json" (
        builtins.toJSON {
          inherit expression;
          base = baseLicences;
          wheels =
            lib.listToAttrs (
              map (name: {
                name = lock.packages.${name}.file_name;
                value = licences.${name}.ids;
              }) shipped
            )
            // lib.mapAttrs' (_: wheel: lib.nameValuePair wheel.file wheel.ids) (
              # What is this repository's own has its licence beside the package's.
              lib.filterAttrs (_: wheel: wheel.ids != [ ]) own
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
                import ../_listed.nix { inherit lib; } (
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
        outputs = map (
          output: if output.id == runOutput.id then output // { kinds = output.kinds ++ kinds; } else output
        ) outputs;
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
      }
      // more.source or { };
      src = pkgs.runCommand "playground-python-files" { nativeBuildInputs = [ pkgs.python3 ]; } ''
        mkdir -p $out/examples $out/packages $out/licenses
        cp ${python-turtle} $out/packages/${turtleFile}
        ${lib.concatStringsSep "\n" (
          lib.mapAttrsToList (file: wheel: "cp ${wheel} $out/packages/${file}") wheels
        )}
        cp ${python-workers}/{lsp,run}.js $out/
        cp ${python-pyodide}/* $out/
        substitute ${packageLock} $out/pyodide-lock.json ${
          lib.concatMapStringsSep " " (
            name:
            ''--replace-fail @${name}@ "$(sha256sum < "$out/packages/${entries.${name}.file_name}" | cut -d ' ' -f 1)"''
          ) (lib.attrNames entries)
        }
        cp ${added} $out/libraries.json
        cp ${python-ty-glue}/{ty_wasm.js,ty_wasm_bg.wasm} $out/
        cp ${python-grammar}/python.tmLanguage.json $out/
        cp ${(import ../_grammar-notice.nix { inherit pkgs; } [ "python" ])} $out/LICENSE.grammar
        cp ${python-licenses}/* $out/
        cp ${
          (import ../_source.nix { inherit pkgs; }).file {
            inherit module;
            parts = parts ++ [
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
        } $out/${id}.SOURCE.txt
        cp ${examples}/* $out/examples/
        ${lib.optionalString (more ? files) "cp -r --no-preserve=mode ${more.files}/. $out/"}
        ${lib.optionalString (chosen != [ ]) "cp ${sitePackages} $out/site-packages.json"}
        ${lib.concatMapStringsSep "\n" (
          name: "cp ${notices.${name}.text} $out/licenses/${name}.txt"
        ) bundled}
        python3 -I ${./licences.py} write ${licenceSpec} $out
      '';
    in
    cp.mkLanguage pkgs {
      inherit id src source;
    };
in
{
  inherit
    mkPackage
    pyodideVersion
    pythonVersion
    ruffVersion
    turtleFile
    ;
}
