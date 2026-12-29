# The Forth package (languages/forth, docs/plan.md L35): Gforth, the GNU project's Forth, its
# engine in C built to WebAssembly by Emscripten.
#
#   engines.forth pkgs { id ? ; name ? ; aliases ? }
#       The package directory built by `lib.mkLanguage'.
#   packages.forth
#       That.
#   packages.forth-gforth
#       gforth.wasm (the engine), gforth.fi (the image: every word Gforth writes in Forth,
#       compiled), and the notices with what the source offer needs. Its output `node' is the
#       same engine linked for Node.js with the machine's files, which makes the image and
#       runs the tests. library.json has the text of the library files that `require' finds:
#       four of Gforth's with the two that they ask for, and this package's ttester.fs.
#   packages.forth-words
#       words.json: the words of that image with their effects and a line on each
#       (languages/forth/words.ts, docs.ts, table.ts), for the editor.
#   packages.forth-workers
#       lsp.js and run.js, the two workers bundled.
#   checks.forth-conformance
#       The conformance kit: an undefined word, hover, completion, a definition, every
#       example.
#   checks.forth-behaviour
#       What the kit does not ask (languages/forth/check.ts): the stacks after a run and after
#       each step, input, files, each kind of error and its place, and a colour for every word.
#   checks.forth-own-tests
#       Gforth's own tests, as its Makefile runs them.
#   checks.forth-standard-tests
#       The test suite of the Forth 2012 standard.
#
# What is pinned and why: Gforth, by its version and hash, from the project's own
# server. languages/forth/gforth.patch is what WebAssembly needs, most of it in the place of
# guard pages (L35 has a table); languages/forth/playground.c what the worker calls and what
# Emscripten's C library lacks; languages/forth/page.fs what the image holds for a run.
#
# Licences: Gforth is GPL-3.0-or-later, and so are the patch, playground.c and the lines on its
# words that come from its source; musl and Emscripten's runtime are MIT. The lines on the
# standard's words are this package's, and so is the grammar.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/forth;

  version = "1.0.2";
  url = "https://net2o.de/gforth-dist/Snapshots/${version}/gforth-${version}.tar.xz";

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [ "stdin" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.state+json"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 10000;
    }
    {
      id = "steps";
      title = "Steps";
      triggers = [ "demand" ];
      takes = [ "stdin" ];
      kinds = [
        "text/x-ansi"
        "text/plain"
        "application/vnd.playground.state+json"
        "application/vnd.playground.trace+json"
      ];
      timeoutMs = 10000;
    }
  ];

  # What the manifest says, without hashes and sizes.
  source = {
    name = "Forth";
    version = "Gforth ${version}";
    description = "Gforth, the GNU project's Forth, built to WebAssembly: every word set of the Forth 2012 standard and Gforth's own words. A cell has 32 bits, and capitals do not count. `require` finds string.fs, random.fs, struct.fs, mini-oof2.fs and ttester.fs only; files are gone after the run; there is no C interface and no threads. A run shows the stacks it leaves, and names an error with its line; Steps shows them after each word. KEY and ACCEPT read the input.";
    aliases = [ "gforth" ];
    extensions = [
      ".fth"
      ".fs"
      ".4th"
    ];
    grammar = {
      scopeName = "source.forth";
      path = "forth.tmLanguage.json";
    };
    editor = {
      comments = {
        line = "\\";
        block = [
          "("
          ")"
        ];
      };
      brackets = [
        [
          "("
          ")"
        ]
      ];
      # A string begins with a word such as `."', never with a quote alone.
      quotes = [ ];
      indentUnit = "  ";
      # 16 at most: without `$();[\]', which few words have.
      wordChars = "!\"#'*+,-./:<=>?@";
    };
    workers = [
      {
        id = "lsp";
        serves = [ "lsp" ];
        variants = [
          {
            runtime = "js";
            entry = "lsp.js";
            files = [
              "lsp.js"
              "words.json"
            ];
            policy = "plain";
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
              "gforth.wasm"
              "gforth.fi"
              {
                path = "library.json";
                lazy = true;
              }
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
            path = "examples/${e.file}.fth";
            expected = "examples/${e.file}.expected";
          }
          // lib.intersectAttrs {
            status = null;
            stdin = null;
          } e
        )
        [
          {
            name = "The stack and a definition";
            file = "hello";
          }
          {
            name = "FizzBuzz";
            file = "fizzbuzz";
          }
          {
            name = "A word that makes words";
            file = "array";
          }
          {
            name = "Floats and locals";
            file = "floats";
          }
          {
            name = "Errors a program handles";
            file = "catch";
          }
          {
            name = "Input";
            file = "input";
            stdin = "examples/input.stdin";
          }
          {
            name = "An empty stack";
            file = "stack-empty";
            status = "error";
          }
        ];
    license = "(MIT OR Apache-2.0) AND GPL-3.0-or-later AND MIT AND SunPro";
  };

  mkForthEngine =
    pkgs: _args:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) forth-gforth forth-words forth-workers;
      src = pkgs.runCommand "playground-forth-files" { } ''
        mkdir -p $out/examples
        cp ${forth-workers}/{lsp,run}.js $out/
        cp ${forth-gforth}/* $out/
        cp ${forth-words} $out/words.json
        cp ${root}/forth.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "forth";
      inherit src source;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.forth'.
  flake.engines.forth = cp.mkEngine "forth" mkForthEngine;

  perSystem =
    { config, pkgs, ... }:
    let
      forth = mkForthEngine pkgs { };

      gforth = pkgs.applyPatches {
        name = "gforth-${version}";
        src = pkgs.fetchurl {
          inherit url;
          hash = "sha256-TnVzhFzfOvcd9hAwQOyeVO3fca27dEpR51vA1kTdvX4=";
        };
        patches = [ (root + "/gforth.patch") ];
        patchFlags = [
          "-p1"
          "-F0"
        ];
      };

      # The test suite of the Forth 2012 standard, 0.13.4, by its commit.
      standardTests = pkgs.fetchFromGitHub {
        owner = "gerryjackson";
        repo = "forth2012-test-suite";
        rev = "4c87e5659c5b79bd7a6664daa56603df080c6f9b";
        hash = "sha256-3SSqjmUfUJq8AjYL5rcyNwr9/mytS0mr48j6IZhpYWM=";
      };

      # The tests' Gforth: the engine for Node.js in Gforth's own tree.
      runTests =
        name: script:
        pkgs.runCommand name { nativeBuildInputs = [ pkgs.nodejs ]; } ''
          cp -r ${gforth} gforth
          chmod -R u+w gforth
          cp ${config.packages.forth-gforth.node}/* gforth/
          cd gforth
          forth() { node $NIX_BUILD_TOP/gforth/gforth-indirect.js -p .:~+ -i $NIX_BUILD_TOP/gforth/gforth.fi "$@"; }
          ${script}
          touch $out
        '';

      # The C functions playground.c stands before: printing, reading the input, `KEY?', `MS', and
      # those that take a range of memory.
      wrapped = [
        "__wasi_fd_write"
        "_wasmfs_stdin_get_char"
        "ioctl"
        "pselect"
        "memmove"
        "memset"
        "memcmp"
        "cmove"
        "cmove_up"
        "read_line"
        "to_float"
        "v_star"
        "faxpy"
        "fwrite"
        "fread"
      ];
    in
    {
      toolchains.gforth = {
        source = "https://net2o.de/gforth-dist/Snapshots/";
        languages = [ "forth" ];
        tag = "*/";
      };

      packages = {
        inherit forth;

        forth-gforth = pkgs.stdenvNoCC.mkDerivation {
          pname = "forth-gforth";
          inherit version;
          src = gforth;
          outputs = [
            "out"
            "node"
          ];
          nativeBuildInputs = [
            pkgs.emscripten
            pkgs.nodejs
          ];
          dontConfigure = true;
          dontFixup = true;
          buildPhase = ''
            # Emscripten builds its C library into a cache on first use.
            export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache

            # UNSUITABLE_CC=none is Gforth's own switch for clang, which it refuses otherwise.
            UNSUITABLE_CC=none emconfigure ./configure -C --host=wasm32-unknown-emscripten \
              --build=${pkgs.stdenv.buildPlatform.config} --without-check --disable-lib CFLAGS=-O2
            # The words that tell how Gforth was built would keep the compiler in the image.
            sed -i 's|/nix/store/[^ "]*/||g' envos.fs

            # NO_DYNAMIC: no machine code made while it runs. FORCE_LL: numbers of two cells by
            # the C compiler's `long long'. GCC_PR15242_WORKAROUND: one jump that all words
            # share, as clang copies every jump of the engine to each of its words otherwise.
            compile() { # <directory> <threading> <file>...
              mkdir -p $1
              for file in "''${@:3}"; do
                emcc -O2 -std=gnu23 -Iarch/generic -Iengine -DHAVE_CONFIG_H -D$2 \
                  -DGFORTH_DEBUGGING -DGCC_PR15242_WORKAROUND=1 -DNO_DYNAMIC -DFORCE_LL \
                  '-DDEFAULTPATH="."' -sSUPPORT_LONGJMP=wasm -fwrapv -fno-strict-aliasing \
                  -fno-delete-null-pointer-checks \
                  -fno-builtin-memmove -fno-builtin-memset -fno-builtin-memcmp \
                  -c $file -o $1/$(basename $file .c).o
              done
            }
            files="engine/main.c engine/io.c engine/signals.c engine/support.c engine/memcmp.c"
            # Two engines: Gforth makes its image with the doubly indirect one, whose code has no
            # address in it, and runs it with the indirect one.
            compile indirect INDIRECT_THREADED engine/engine.c &
            compile doubly DOUBLY_INDIRECT engine/engine.c &
            wait -n && wait -n
            compile indirect INDIRECT_THREADED $files engine/libmain.c
            compile doubly DOUBLY_INDIRECT $files engine/libmain.c
            link() { emcc -O2 -sSUPPORT_LONGJMP=wasm -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=1MB "$@"; }
            link indirect/*.o -sNODERAWFS -sEXIT_RUNTIME -o gforth-indirect.js
            link doubly/*.o -sNODERAWFS -sEXIT_RUNTIME -o gforth-doubly.js

            # The image, as Gforth's gforthmi makes it: the same words at two addresses, and one
            # file of what the two have in common, with the places that differ.
            cp ${root + "/page.fs"} page.fs
            forth() { node ./gforth-doubly.js -p .:~+ "$@"; }
            load="exboot.fs startup.fs"
            forth --clear-dictionary --no-offset-im --die-on-signal=2 -i kernl32l.fi $load page.fs \
              -e "savesystem one.fi"
            forth --clear-dictionary --offset-image --die-on-signal=2 -i kernl32l.fi $load page.fs \
              -e "savesystem two.fi"
            forth -i kernl32l.fi $load comp-i.fs -e "comp-image one.fi two.fi gforth.fi bye"

            # The module: no glue, an `_initialize', files in its own memory (WASMFS), and the first
            # megabyte left empty, so that a number is seldom an address.
            compile indirect INDIRECT_THREADED ${root + "/playground.c"}
            rm indirect/libmain.o
            link indirect/*.o -sSTANDALONE_WASM -sWASMFS --no-entry -sGLOBAL_BASE=1048576 \
              -sMAXIMUM_MEMORY=268435456 \
              -sEXPORTED_FUNCTIONS=_malloc,_emscripten_stack_get_current,__emscripten_stack_restore \
              ${pkgs.lib.concatMapStringsSep " " (name: "-Wl,--wrap=${name}") wrapped} \
              -o gforth.wasm
          '';
          installPhase = ''
            mkdir $out $node
            cp gforth.wasm gforth.fi $out/
            node ${root + "/library.ts"} $out/library.json {string,glocals,random,struct,mini-oof2,struct-val}.fs \
              ${root + "/ttester.fs"}
            cp gforth-indirect.js gforth-indirect.wasm gforth.fi $node/

            cp COPYING $out/gforth.LICENSE.txt
            cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE.txt
            cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE.txt
            # What the GPL asks for beside the program: its source, and how it was built.
            cp ${
              (import ./_source.nix { inherit pkgs; }).file {
                module = "modules/languages/forth.nix";
                parts = [
                  {
                    name = "Gforth ${version}, changed in December 2026 (words.json quotes it on what its words do)";
                    licence = "GPL-3.0-or-later";
                    inherit url;
                  }
                ];
                changes = map (file: root + "/${file}") [
                  "gforth.patch"
                  "playground.c"
                  "page.fs"
                ];
              }
            } $out/gforth.SOURCE.txt
          '';
          outputChecks.out.allowedReferences = [ ];
          __structuredAttrs = true;
        };

        forth-words = config.npmTask {
          name = "forth-words";
          files =
            map (f: root + "/${f}") [
              "docs.ts"
              "engine.ts"
              "read.ts"
              "table.ts"
              "word.ts"
              "words-json.ts"
              "words.ts"
            ]
            ++ [ ../../languages/ended.ts ];
          script = "node languages/forth/words-json.ts ${config.packages.forth-gforth} ${gforth} $TMPDIR/words.json";
          installPhase = "cp $TMPDIR/words.json $out";
        };

        forth-workers = config.npmTask {
          name = "forth-workers";
          files = [
            ../../languages/ended.ts
            ../../languages/show.ts
            ../../languages/trace.ts
          ]
          ++ map (f: root + "/${f}") [
            "build.ts"
            "engine.ts"
            "lsp.ts"
            "run.ts"
            "scan.ts"
            "steps.ts"
            "word.ts"
          ];
          script = "node languages/forth/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        forth-conformance = cp.checkLanguage pkgs forth {
          invalid.text = "1 2 PLUS .\n";
          diagnostic.text = "1 2 PLUS .\n";
          hover = {
            text = "1 2 over . . .\n";
            line = 0;
            character = 5;
            contains = "x1 x2 -- x1 x2 x1";
          };
          completion = {
            text = "1 2 +L\n";
            line = 0;
            character = 6;
            label = "+LOOP";
          };
          definition = {
            text = ": SQUARE DUP * ;\n3 SQUARE .\n";
            line = 1;
            character = 4;
            target = {
              line = 0;
              character = 2;
            };
          };
        };

        forth-behaviour = config.npmTask {
          name = "forth-behaviour";
          full = true;
          files =
            map (f: root + "/${f}") [
              "check.ts"
              "engine.ts"
              "read.ts"
            ]
            ++ [
              ../../languages/ended.ts
              ../../languages/trace.ts
            ];
          script = "node languages/forth/check.ts ${forth}";
        };

        # The groups of the Makefile's `checkone' and `check-nofast', with what they compare; not
        # the one that generates the engine's source again.
        forth-own-tests = runTests "forth-own-tests" ''
          same() { diff -u $1 - || { echo "$1 differs"; exit 1; }; }
          forth test/tester.fs -e 'warnings off' test/{coretest,postpone,dbltest,string,float}.fs \
            test/{complex,deferred,coreext,search}.fs -e bye 2> /dev/null | same test/coretest.out
          forth test/other.fs -e bye
          forth test/signals.fs -e bye
          forth test/coremore.fs test/gforth.fs test/macros.fs -e bye 2>&1 | same test/gforth.out
          forth test/xchar.fs -e bye
          forth test/checkans.fs -e bye | same test/checkans.out
          forth test/fp/runfptests.fth -e bye | same test/fp/fptest.out
          forth test/read-line.fs -e bye | same test/read-line.out
          forth regexp.fs test/regexp-test.fs | same test/regexp.out
          forth test/gforth-nofast.fs -e bye
        '';

        # Two tests of SUBSTITUTE with an empty text fail, as they do in a native Gforth.
        forth-standard-tests = runTests "forth-standard-tests" ''
          cp -r ${standardTests}/src standard
          chmod -R u+w standard
          cd standard
          echo 'some typed text' | forth runtests.fth -e bye > log 2>&1 || { cat log; exit 1; }
          sed -n '/Error Report/,$p' log
          grep -q 'Forth tests completed' log
          [ "$(grep -c '^INCORRECT RESULT\|^WRONG NUMBER' log)" = 2 ]
          [ "$(grep -c '^INCORRECT RESULT: .*Zero length string substituted' log)" = 2 ]
          grep -qE '^Total +2$' log
        '';
      };
    };
}
