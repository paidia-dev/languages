# The Lua language package (languages/lua, the framework's docs/plan.md D45):
#
#   packages.lua            the package directory: manifest.json, the two
#                           workers, lua.wasm, the grammar and the examples,
#                           with their licences
#   packages.lua-wasm       lua.wasm: Lua's C sources (nixpkgs' `lua5_5`) and
#                           languages/lua/playground.c, built by Emscripten as
#                           a standalone module with no JavaScript glue
#   packages.lua-workers    lsp.js and run.js, the two workers bundled
#   checks.lua-conformance  the conformance kit: a diagnostic, hover and
#                           completion, every example, cancellation
#   checks.lua-examples     the examples again, as the kit does not count
#                           them separately
#   checks.lua-input        a stdin line and an argument reach the program
#                           (languages/lua/input.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), both on the same module:
#   lsp   Lua's own parser for diagnostics; hover and completion from a table
#         of the standard library and a scan of the text (no Lua involved).
#   run   `run` (a fresh state per run, `print` and `io.write` streamed) and
#         `bytecode` (luac's listing, each instruction linked to its line).
# Two, not one, so that a program that never ends restarts the runner and not
# the editor's diagnostics.
#
# Why Lua 5.5 and not 5.4: it is the current release (5.5.0, December 2025),
# and nixpkgs has it. The source is `pkgs.lua5_5.src`, so the flake lock pins
# it; to build another release, take its `src` here.
#
# Why Emscripten, standalone: Lua reports errors with setjmp/longjmp, which
# needs a toolchain with exception support. `-sSUPPORT_LONGJMP=wasm` uses
# WebAssembly's exception handling (Chromium, Firefox and WebKit all have
# it), so the module needs no JavaScript glue and no `eval`; its few imports
# are in languages/lua/engine.ts. No filesystem (`-sFILESYSTEM=0`): a program
# has none, and `io.open` fails. Memory grows to 256 MiB, then Lua raises "not
# enough memory". Neither threads nor SharedArrayBuffer.
#
# Licences: Lua is MIT; the module also holds musl's C library (MIT) and
# Emscripten's runtime (MIT). The grammar is the package's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/lua;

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

  bytecodeOutput = {
    id = "bytecode";
    title = "Bytecode";
    triggers = [ "change" ];
    kinds = [
      "application/vnd.playground.code+json"
      "text/x-ansi"
    ];
    timeoutMs = 10000;
  };

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) lua-wasm lua-workers lua-licenses;
      source = {
        name = "Lua";
        description = "Lua 5.5 in your browser: run by Lua itself on WebAssembly, parsed by it for the editor, with the bytecode listing.";
        aliases = [ ];
        extensions = [ ".lua" ];
        version = pkgs.lua5_5.version;
        grammar = {
          scopeName = "source.lua";
          path = "lua.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "--";
            block = [
              "--[["
              "]]"
            ];
          };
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
                  "lua.wasm"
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
                  "lua.wasm"
                  "config.json"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [
          runOutput
          bytecodeOutput
        ];
        examples = [
          {
            name = "Strings and a loop";
            path = "examples/hello.lua";
            expected = "examples/hello.expected";
          }
          {
            name = "A metatable";
            path = "examples/metatable.lua";
            expected = "examples/metatable.expected";
          }
          {
            name = "Coroutines";
            path = "examples/coroutines.lua";
            expected = "examples/coroutines.expected";
          }
          {
            name = "A runtime error";
            path = "examples/runtime-error.lua";
            expected = "examples/runtime-error.expected";
            status = "error";
          }
          {
            name = "A syntax error";
            path = "examples/syntax-error.lua";
            expected = "examples/syntax-error.expected";
            status = "error";
          }
          {
            name = "Input and arguments";
            path = "examples/input.lua";
            expected = "examples/input.expected";
          }
        ];
        license = "(MIT OR Apache-2.0) AND MIT";
      };
      src = pkgs.runCommand "playground-lua-files" { } ''
        mkdir -p $out/examples
        cp ${lua-workers}/{lsp,run}.js $out/
        cp ${lua-wasm}/lua.wasm $out/
        cp ${root}/lua.tmLanguage.json $out/
        cp ${lua-licenses}/* $out/
        cp ${
          pkgs.writeText "config.json" (
            builtins.toJSON {
              outputs = [
                runOutput
                bytecodeOutput
              ];
            }
          )
        } $out/config.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "lua";
      inherit src source;
    };
in
{
  flake.engines.lua = cp.mkEngine "lua" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      lua = mkPackage pkgs;
    in
    {
      packages = {
        lua-wasm =
          let
            inherit (pkgs) lua5_5;
          in
          pkgs.runCommand "lua-wasm-${lua5_5.version}" { nativeBuildInputs = [ pkgs.emscripten ]; } ''
            # Emscripten builds its C library into a cache on first use.
            export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
            mkdir src
            tar xzf ${lua5_5.src} -C src --strip-components=1
            cp ${root}/playground.c src/src/
            cd src/src
            mkdir -p $out
            # Every file of liblua (everything but lua.c and luac.c, which
            # playground.c includes for its listing).
            # -std=gnu99: what Lua's own makefile asks for. SUPPORT_LONGJMP=wasm:
            # setjmp/longjmp as WebAssembly exceptions. STANDALONE_WASM and
            # --no-entry: a module with no glue and an `_initialize`.
            # FILESYSTEM=0: no file system. ALLOW_MEMORY_GROWTH up to
            # MAXIMUM_MEMORY (256 MiB): Lua raises "not enough memory" there.
            # STACK_SIZE: 1 MiB for C recursion (Lua limits it to 200 levels;
            # the Lua stack is on the heap). EXPORTED_FUNCTIONS: what engine.ts calls.
            emcc -O2 -std=gnu99 -sSUPPORT_LONGJMP=wasm -I. \
              playground.c \
              lapi.c lcode.c lctype.c ldebug.c ldo.c ldump.c lfunc.c lgc.c llex.c lmem.c \
              lobject.c lopcodes.c lparser.c lstate.c lstring.c ltable.c ltm.c lundump.c \
              lvm.c lzio.c lauxlib.c lbaselib.c lcorolib.c ldblib.c liolib.c lmathlib.c \
              loadlib.c loslib.c lstrlib.c ltablib.c lutf8lib.c linit.c \
              -sSTANDALONE_WASM -sFILESYSTEM=0 --no-entry \
              -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=268435456 \
              -sSTACK_SIZE=1048576 \
              -sEXPORTED_FUNCTIONS=_malloc,_free,_pg_check,_pg_run,_pg_list,_pg_text,_pg_text_len,_pg_version \
              -o $out/lua.wasm
          '';

        # The licences that travel with the module.
        lua-licenses = pkgs.runCommand "lua-licenses" { } ''
          mkdir $out
          # Lua's licence is the comment that closes lua.h.
          tar xzf ${pkgs.lua5_5.src} --strip-components=2 --wildcards '*/src/lua.h'
          sed -n '/^\/\*\*\*\*\*\*\*\*\*\*/,/^\*\*\*\*\*\*\*\*\*\*/p' lua.h \
            | sed -e '1d;$d' -e 's/^\* \{0,1\}//' > $out/lua.LICENSE
          cp ${pkgs.emscripten}/share/emscripten/system/lib/libc/musl/COPYRIGHT $out/musl.LICENSE
          cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
        '';

        lua-workers = config.npmTask {
          name = "lua-workers";
          files = [
            (lib.fileset.fileFilter (
              f: (f.hasExt "ts" || f.hasExt "lua") && !lib.hasSuffix ".test.ts" f.name
            ) root)
          ];
          script = "node languages/lua/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        inherit lua;
      };

      checks = {
        lua-conformance = cp.checkLanguage pkgs lua {
          invalid.text = "x = = 1\n";
          diagnostic.text = "x = = 1\n";
          hover = {
            text = ''print(string.rep("a", 3))'' + "\n";
            line = 0;
            character = 14;
            contains = "string.rep";
          };
          completion = {
            text = "local s = string.re\n";
            line = 0;
            character = 19;
            label = "rep";
          };
        };
        lua-examples = cp.checkLanguage pkgs lua { };

        lua-input = config.npmTask {
          name = "lua-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/lua/input.check.ts ${lua}";
        };
      };
    };
}
