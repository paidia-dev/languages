# The R language package (languages/r, docs/plan.md L42):
#
#   engines.r pkgs { id ? "r"; name ? ; aliases ? ; libraries ? [ ]; sources ? { }; }
#                           the package with R packages that a program takes with `library()':
#                           `libraries' are names in nixpkgs' `rPackages' (or a derivation of its
#                           `buildRPackage'), `sources' a site's own by name, each a directory with a
#                           DESCRIPTION file. What they need comes along (_r/packages.nix)
#   packages.r              the package directory: manifest.json, the two workers, R, the help that the
#                           editor shows, the grammar and the examples, with their licences
#   packages.r-packages     the same with ggplot2, dplyr, R's recommended packages and one of our own, id
#                           r-packages: checks.r-libraries' and the browser tests' (`e2ePackages')
#   packages.r-flang        the Fortran compiler for WebAssembly (_r/flang.nix)
#   packages.r-host         the same R for the machine that builds (_r/r.nix)
#   packages.r-wasm         r.js and r.wasm: R's release source built with webR's small patches
#                           (_r/r.nix)
#   packages.r-grammar      the grammar, from Shiki
#   packages.r-workers      lsp.js and run.js, the two workers bundled
#   checks.r-conformance    the conformance kit: a diagnostic, hover and completion, every example,
#                           cancellation
#   checks.r-input          a line of input and an argument reach the program, and nothing of a run
#                           reaches the next (languages/r/input.check.ts)
#   checks.r-behaviour      warnings, errors and their lines, the page's hidden code, plots, and what a
#                           page has not (languages/r/behaviour.check.ts)
#   checks.r-native         R's own tests and the examples of its packages' help, against what the native
#                           R of this build prints, on x86_64-linux; native.known names what differs
#                           and why (languages/r/native.check.ts)
#   checks.r-libraries      packages and a site's own one, in a run and in the editor
#                           (languages/r/libraries.check.ts)
#   checks.r-library-refused   a package that a page cannot have does not build, and says why
#
# Two workers (the framework's docs/protocol.md §3), each with an R of its own:
#   lsp   R's parser for the diagnostics; hover and completion from R's environment, its help pages and a
#         scan of the text. It runs nothing of the reader's.
#   run   `run': the program as `Rscript' runs it, in R as it was after its start. `tree': its syntax tree.
# Two, not one, so that a program that never ends restarts the runner and not the editor's diagnostics.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/r;

  r = pkgs: import ./_r/r.nix { inherit pkgs lib; };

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
      "image/svg+xml"
    ];
    timeoutMs = 60000;
  };
  treeOutput = {
    id = "tree";
    title = "Syntax tree";
    triggers = [ "change" ];
    kinds = [
      "application/vnd.playground.tree+json"
      "application/vnd.playground.diagnostics+json"
      "text/plain"
    ];
    timeoutMs = 30000;
  };

  # What R's own files are under, whichever packages are added (docs/plan.md L42): the package's code, R,
  # what its sources hold of others, the libraries linked in, the runtimes of the compilers, the fonts and
  # the grammar.
  baseLicences = [
    "(MIT OR Apache-2.0)"
    "GPL-3.0-only"
    "LGPL-2.1-or-later"
    "LGPL-2.1-only"
    "BSD-3-Clause"
    "BSD-3-Clause-Open-MPI"
    "BSD-2-Clause"
    "(BSD-3-Clause WITH PCRE2-exception)"
    "(Apache-2.0 WITH LLVM-exception)"
    "MIT"
    "Zlib"
    "libpng-2.0"
    "0BSD"
    "bzip2-1.0.6"
    "Unicode-3.0"
    "FTL"
    "HPND"
    "HPND-sell-variant"
    "Xfig"
    "LicenseRef-ATT-Loess"
    "SunPro"
    "OFL-1.1"
    "Bitstream-Vera"
    "APAFML"
    "LicenseRef-Public-Domain"
  ];

  mkPackage =
    pkgs: packages: sources:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) r-grammar r-wasm r-workers;
      built = r-wasm.r;
      sources' = import ./_source.nix { inherit pkgs; };
      chosen = built.resolve packages sources;
      names = map (p: p.name) chosen;
      shown = lib.filter (p: p.asked) chosen;
      config = {
        # The packages that a program can take, each with those it needs: the bundles to load. The native
        # R adds what each loads where it is there, with what that needs: ggplot2 dplyr.
        packages = lib.listToAttrs (map (p: lib.nameValuePair p.name p.all) chosen);
        # Those that the site asked for, for the message about one that is not there.
        asked = map (p: p.name) shown;
        own = lib.subtractLists built.attached built.own;
        # R's own size for a plot, 7 by 7 inches (languages/r/profile.R), in points.
        page = {
          width = 504;
          height = 504;
        };
      };
      configured =
        pkgs.runCommand "r-config.json"
          {
            nativeBuildInputs = [
              built.native
              pkgs.jq
            ];
            R_LIBS = lib.concatMapStringsSep ":" (p: "${p.native}/library") chosen;
          }
          ''
            cp ${pkgs.writeText "config.json" (builtins.toJSON config)} config.json
            for name in ${toString names}; do
              loaded=$(Rscript -e 'suppressPackageStartupMessages(library(commandArgs(TRUE), character.only = TRUE))' \
                -e 'cat(loadedNamespaces())' $name)
              jq --arg name $name --arg loaded "$loaded" \
                '.packages as $all | .packages[$name] |=
                  ([(. + ($loaded / " "))[] | select(in($all)) | $all[.][]] | unique)' \
                config.json > next.json
              mv next.json config.json
            done
            cp config.json $out
          '';
      # A package's bundle and help come when a program takes it with `library()` (D189): the workers
      # `need` the bundle then (languages/r/engine.ts), and a failed download is asked for again.
      lazy = path: {
        inherit path;
        lazy = true;
      };
      parts = [
        "r.js"
        "r.wasm"
        "files.json"
        "config.json"
        "base.data"
      ]
      ++ map (name: lazy "${name}.data") names;
      source = {
        name = "R";
        description =
          "R ${built.version} in your browser: R itself, built to WebAssembly, with its own packages"
          + (
            if shown == [ ] then
              ""
            else
              " and ${import ./_listed.nix { inherit lib; } (map (p: "${p.name} ${p.version}") shown)}"
          )
          + ". Plots are drawn as SVG, with boxes for Chinese, Japanese and Korean text. No network, no other programs, one thread, and no help pages but in the editor.";
        aliases = [ "rscript" ];
        extensions = [
          ".R"
          ".r"
        ];
        readsFiles = true;
        inherit (built) version;
        grammar = {
          scopeName = "source.r";
          path = "r.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
          quotes = [
            "\""
            "'"
          ];
          indentUnit = "  ";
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
                  "help.json"
                ]
                ++ parts
                ++ map (name: "docs/${name}.json") config.own
                ++ map (name: lazy "docs/${name}.json") names;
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
                  "graphics.data"
                ]
                ++ parts;
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [
          runOutput
          treeOutput
        ];
        examples = [
          {
            name = "Clean hands: a figure from 1847";
            path = "examples/hands.R";
          }
          {
            name = "Four tables with the same numbers";
            path = "examples/anscombe.R";
            expected = "examples/anscombe.expected";
          }
          {
            name = "Who was admitted? A paradox";
            path = "examples/berkeley.R";
            expected = "examples/berkeley.expected";
          }
          {
            name = "The air on Mauna Loa";
            path = "examples/plots.R";
            expected = "examples/plots.expected";
          }
          {
            name = "A warning and an error";
            path = "examples/error.R";
            expected = "examples/error.expected";
            status = "error";
          }
          {
            name = "A table from a file";
            path = "examples/files.R";
            expected = "examples/files.expected";
            files = [
              {
                path = "beans.csv";
                source = "examples/beans.csv";
              }
            ];
          }
          {
            name = "Input and arguments";
            path = "examples/input.R";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
        ];
        license = lib.concatStringsSep " AND " (
          lib.unique (baseLicences ++ lib.concatMap (p: lib.splitString " AND " p.licence) chosen)
        );
      };
      src = pkgs.runCommand "playground-r-files" { } ''
        mkdir -p $out/examples
        cp ${r-workers}/{lsp,run}.js $out/
        cp ${r-wasm}/r.{js,wasm} $out/
        cp ${built.bundles chosen}/* $out/
        cp -r ${built.docs chosen}/* $out/
        cp ${r-grammar}/* $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "r" ])} $out/LICENSE.grammar
        cp -r ${built.licences chosen} $out/licenses
        cp ${configured} $out/config.json
        cp ${
          sources'.file {
            module = "modules/languages/r.nix";
            parts = [
              {
                name = "R ${built.version}, with LGPL-2.1-or-later parts";
                licence = "GPL-3.0-only";
                url = "https://cran.r-project.org/src/base/R-4/R-${built.version}.tar.gz";
              }
              {
                package = pkgs.libiconvReal;
                licence = "LGPL-2.1-or-later";
              }
              {
                package = pkgs.cairo;
                licence = "LGPL-2.1-only";
              }
            ]
            # What a site adds; R's own packages are in R's source.
            ++ map (p: {
              name = "${p.name} ${p.version}";
              inherit (p) licence;
              url = sources'.urlOf p;
            }) (lib.filter (p: p.src ? urls) chosen);
            changes = [
              ./_r/r-configure.patch
              ./_r/r-page.patch
              ./_r/r-wasm.patch
            ];
          }
        } $out/r.SOURCE.txt
        cp ${root + "/examples"}/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "r";
      inherit src source;
    };
in
{
  flake.engines.r = cp.mkEngine "r" (
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    mkPackage pkgs libraries sources
  );

  perSystem =
    { config, pkgs, ... }:
    let
      built = r pkgs;
      package = mkPackage pkgs [ ] { };
      with-packages = self.engines.r pkgs {
        id = "r-packages";
        name = "R with ggplot2 and dplyr";
        aliases = [ ];
        libraries = [
          "ggplot2"
          "dplyr"
        ]
        ++ built.recommended;
        sources.greetings = root + "/fixtures/greetings";
      };
      # The workers' sources, without tests and checks.
      workers = lib.fileset.fileFilter (
        f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
      ) root;
      check =
        name: arguments:
        config.npmTask {
          name = "r-${name}";
          full = true;
          files = [
            workers
            (root + "/${name}.check.ts")
            (root + "/../late-lines.check.ts")
          ];
          script = "node languages/r/${name}.check.ts ${arguments}";
        };
    in
    {
      toolchains.r = {
        source = "https://cran.r-project.org/src/base/R-4/";
        tag = "R-*.tar.gz";
      };

      packages = {
        r-flang = built.fortran.flang;
        r-host = built.native;
        r-wasm = built.module;

        r-grammar = config.npmTask {
          name = "r-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/r/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        r-workers = config.npmTask {
          name = "r-workers";
          files = [
            workers
            (root + "/../ended.ts")
            (root + "/../gather.ts")
            (root + "/../libraries.ts")
          ];
          script = "node languages/r/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        r = package;
        r-packages = with-packages;
      };

      e2ePackages = [ with-packages ];

      checks = {
        r-conformance = cp.checkLanguage pkgs package {
          invalid.text = "x <- 1\na b\n";
          diagnostic.text = "x <- 1\na b\n";
          hover = {
            text = "x <- median(c(1, 2))\n";
            line = 0;
            character = 7;
            contains = "Compute the sample median";
          };
          completion = {
            text = "x <- media\n";
            line = 0;
            character = 10;
            label = "median";
          };
        };
        r-input = check "input" "${package}";
        r-behaviour = check "behaviour" "${package}";

        # `sites': for the binary cache (modules/dev/cache.nix), another one beside it.
        r-libraries = check "libraries" "${with-packages}" // {
          sites = [
            with-packages
            (self.engines.r pkgs { sources.broken = root + "/fixtures/broken"; })
          ];
        };

        # A package that calls a function which Emscripten has not stops the build, by name and with the function.
        r-library-refused =
          let
            broken = lib.head (built.resolve [ ] { broken = root + "/fixtures/broken"; });
            refused = pkgs.testers.testBuildFailure broken.wasm;
          in
          pkgs.runCommand "check-r-library-refused" { } ''
            log=${refused}/testBuildFailure.log
            grep -q "semget (in broken.so)" $log
            grep -qF "the package \`broken' calls what a page has not" $log
            touch $out
          '';
      }
      # native.known is about this system: its long doubles have 80 bits, and its C library is glibc.
      // lib.optionalAttrs (pkgs.stdenv.hostPlatform.system == "x86_64-linux") {
        r-native = config.npmTask {
          name = "r-native";
          files = [
            workers
            (root + "/native.check.ts")
            (root + "/native.known")
            (root + "/cases.R")
            (root + "/../ended.ts")
          ];
          script = ''
            export LOCALE_ARCHIVE=${pkgs.glibcLocales}/lib/locale/locale-archive
            node languages/r/native.check.ts ${package} ${built.native} ${built.source}
          '';
        };
      };
    };
}
