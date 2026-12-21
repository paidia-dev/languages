# The jq package (languages/jq, docs/plan.md L35): jq's own command, built from its C
# sources by Emscripten, on the reader's input and arguments.
#
#   engines.jq pkgs { id ? ; name ? ; aliases ? }
#       The package directory built by `lib.mkLanguage'.
#   packages.jq
#       That.
#   packages.jq-wasm
#       jq.wasm: libjq and Oniguruma as jq's release builds them, with jq's main.c included
#       by languages/jq/playground.c, a standalone module with no JavaScript glue; and the
#       licences of what is in it.
#   packages.jq-functions
#       functions.json: the builtin functions that jq.wasm says it has, with this package's
#       line on each (languages/jq/builtins.ts), for hover and completion.
#   packages.jq-workers
#       lsp.js and run.js, the two workers bundled.
#   checks.jq-conformance
#       The conformance kit: an undefined name, hover, completion, a definition, every
#       example.
#   checks.jq-examples
#       The examples again, as the kit does not count them separately.
#   checks.jq-behaviour
#       What the kit does not ask (languages/jq/check.ts): input, options and variables from
#       the arguments, the examples on their default input, errors and their places.
#
# The source is `pkgs.jq.src', the release's own tarball with its configure script, so the
# flake lock pins it: jq 1.8.2, the current release. The recipe is that of jq-wasm (MIT),
# the build jq's own playground runs, without its JavaScript: `emconfigure ./configure' and
# `emmake make'. STANDALONE_WASM and FILESYSTEM=0: a module with no glue and no files, whose
# few imports are in languages/jq/engine.ts.
#
# Licences: jq is MIT, and holds David M. Gay's dtoa (dtoa), decNumber (ICU), and a strptime
# of NetBSD's and a few lines of Heimdal's (BSD-2-Clause); Oniguruma is BSD-2-Clause, musl
# and Emscripten's runtime MIT. Their notices travel with the module. The manual
# (CC-BY-3.0) is not used: the lines on the functions are this package's.
{
  self,
  cp,
  ...
}:
let
  root = ../../languages/jq;

  outputs = [
    {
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
      timeoutMs = 10000;
    }
  ];

  mkSource = version: {
    name = "jq";
    inherit version;
    description = "jq ${version}'s own command, built to WebAssembly. The code is the filter, the input is the JSON it reads, and the arguments are jq's own options, such as -r, -s, -c or --arg name value. With no input the filter runs on null.";
    aliases = [ ];
    extensions = [ ".jq" ];
    grammar = {
      scopeName = "source.jq";
      path = "jq.tmLanguage.json";
    };
    editor = {
      comments.line = "#";
      brackets = [
        [
          "("
          ")"
        ]
        [
          "["
          "]"
        ]
        [
          "{"
          "}"
        ]
      ];
      indentUnit = "  ";
      wordChars = "$@";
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
              "jq.wasm"
              "functions.json"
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
              "jq.wasm"
              "config.json"
            ];
            policy = "wasm";
          }
        ];
      }
    ];
    inherit outputs;
    examples =
      map
        (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.jq";
            # The output's text without its colours; `expected' would hold their escapes.
            expectedOutputs.run = "examples/${e.file}.expected";
          }
          // (if e ? status then { inherit (e) status; } else { })
        )
        [
          {
            name = "Choose and reshape";
            file = "reshape";
          }
          {
            name = "Functions and a fold";
            file = "functions";
          }
          {
            name = "Lines of text";
            file = "strings";
          }
          {
            name = "Input and arguments";
            # The site shows the input fields on `input.*', with input.stdin and input.argv
            # in them (docs/plan.md L15, L35).
            file = "input";
          }
          {
            name = "A type error, caught and not";
            file = "type-error";
            status = "error";
          }
          {
            name = "An undefined name";
            file = "undefined";
            status = "error";
          }
        ];
    license = "(MIT OR Apache-2.0) AND MIT AND dtoa AND ICU AND BSD-2-Clause";
  };

  mkJqEngine =
    pkgs: _args:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) jq-functions jq-wasm jq-workers;
      src = pkgs.runCommand "playground-jq-files" { } ''
        mkdir -p $out/examples
        cp ${jq-workers}/{lsp,run}.js $out/
        cp ${jq-wasm}/* $out/
        cp ${jq-functions} $out/functions.json
        cp ${pkgs.writeText "jq-config.json" (builtins.toJSON { inherit outputs; })} $out/config.json
        cp ${root}/jq.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "jq";
      inherit src;
      source = mkSource pkgs.jq.version;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.jq'.
  flake.engines.jq = cp.mkEngine "jq" mkJqEngine;

  perSystem =
    { config, pkgs, ... }:
    let
      jq = mkJqEngine pkgs { };
    in
    {
      packages = {
        inherit jq;

        jq-wasm =
          pkgs.runCommand "jq-wasm-${pkgs.jq.version}"
            {
              nativeBuildInputs = [ pkgs.emscripten ];
              allowedReferences = [ ];
            }
            ''
              # Emscripten builds its C library into a cache on first use.
              export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
              mkdir src
              tar xzf ${pkgs.jq.src} -C src --strip-components=1
              cd src
              # `%D' and `%x' in a date's format are month, day, year, as C and POSIX say.
              substituteInPlace src/util.c --replace-fail '"%y/%m/%d"' '"%m/%d/%y"'
              # `configure' must not find musl's strptime, which reads `%s', `%j' and `%U' and drops
              # them: jq then compiles its own, NetBSD's.
              export ac_cv_funclib_strptime=no
              emconfigure ./configure --with-oniguruma=builtin --enable-static --disable-shared \
                --disable-docs --disable-valgrind CFLAGS=-O2
              # playground.c is compiled by the Makefile's own rule, with jq's flags for main.c.
              cp ${root + "/playground.c"} src/playground.c
              emmake make -C vendor/oniguruma
              emmake make src/version.h src/config_opts.inc src/builtin.inc
              # What `--build-configuration' prints, without the compiler's path in the store.
              sed -i 's| CC=[^ "]*||' src/config_opts.inc
              emmake make -j$NIX_BUILD_CORES libjq.la src/playground.o

              mkdir $out
              # STANDALONE_WASM and --no-entry: a module with no glue and an `_initialize'.
              # ALLOW_MEMORY_GROWTH up to MAXIMUM_MEMORY (256 MiB). STACK_SIZE: jq recurses into
              # nested data, 3,000 levels in 8 MiB; past that the browser's own stack ends it.
              # EXPORTED_FUNCTIONS: what engine.ts calls.
              emcc -O2 src/playground.o .libs/libjq.a vendor/oniguruma/src/.libs/libonig.a \
                -sSTANDALONE_WASM -sFILESYSTEM=0 --no-entry \
                -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=268435456 -sSTACK_SIZE=8388608 \
                -sEXPORTED_FUNCTIONS=_malloc,_free,_pg_run,_pg_check,_pg_text,_pg_length \
                -o $out/jq.wasm

              # jq's notice holds those of dtoa, decNumber, strptime and Heimdal.
              cp COPYING $out/jq.LICENSE.txt
              cp vendor/oniguruma/COPYING $out/oniguruma.LICENSE.txt
              cp ${pkgs.emscripten}/share/emscripten/system/lib/libc/musl/COPYRIGHT $out/musl.LICENSE.txt
              cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE.txt
            '';

        jq-functions = config.npmTask {
          name = "jq-functions";
          files = map (f: root + "/${f}") [
            "builtins.ts"
            "engine.ts"
            "functions.ts"
          ];
          script = "node languages/jq/functions.ts ${config.packages.jq-wasm}/jq.wasm $TMPDIR/functions.json";
          installPhase = "cp $TMPDIR/functions.json $out";
        };

        jq-workers = config.npmTask {
          name = "jq-workers";
          files = [
            ../../languages/print.ts
          ]
          ++ map (f: root + "/${f}") [
            "build.ts"
            "builtins.ts"
            "engine.ts"
            "lsp.ts"
            "messages.ts"
            "run.ts"
            "scan.ts"
            "syntax.ts"
          ];
          script = "node languages/jq/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        jq-conformance = cp.checkLanguage pkgs jq {
          invalid.text = ".a | nothing\n";
          diagnostic.text = ".a | nothing\n";
          hover = {
            text = "[1, 2] | map(. + 1)\n";
            line = 0;
            character = 10;
            contains = "map(f)";
          };
          completion = {
            text = ".users | group_b\n";
            line = 0;
            character = 16;
            label = "group_by";
          };
          definition = {
            text = "def double: . * 2;\n4 | double\n";
            line = 1;
            character = 6;
            target = {
              line = 0;
              character = 4;
            };
          };
        };

        jq-examples = cp.checkLanguage pkgs jq { };

        jq-behaviour = config.npmTask {
          name = "jq-behaviour";
          full = true;
          files = [
            (root + "/check.ts")
            (root + "/examples")
          ];
          script = "node languages/jq/check.ts ${jq}";
        };
      };
    };
}
