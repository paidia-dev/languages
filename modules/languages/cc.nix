# The C and C++ language packages (languages/cc; docs/plan.md L34): clang and
# lld themselves in the browser, which compile the reader's program to
# WebAssembly, and the program run there. The two share everything but their
# manifests, grammars, examples and C++'s headers and libraries.
#
#   engines.c, engines.cpp    pkgs { }: a package directory built by
#                             `lib.mkLanguage'
#   packages.c, packages.cpp  those
#   packages.cc-clangd, cc-llvm, cc-files, cc-modules, cc-src, cc-sysroot, cc-tablegen
#                             the toolchain and the parts it is made of
#                             (_cc/toolchain.nix)
#   packages.cc-workers       the workers bundled: clangd.js and lsp.js for the editor, run.js
#   packages.cc-grammars      Shiki's C and C++ grammars with their licence
#   checks.<id>-conformance   the conformance kit: a diagnostic, hover and
#                             completion, every example, cancellation
#   checks.<id>-input         a stdin line and an argument reach the program, and Stop ends one that asks
#                             (languages/cc/input.check.ts)
#   checks.<id>-files         headers, sources and texts beside the code in a run
#                             and in the editor (languages/cc/files.check.ts, L91)
#   checks.<id>-behaviour     how a failing program says why, every output,
#                             `import std;', and the editor with clangd and with
#                             clang (languages/cc/behaviour.check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   clangd, LLVM's language server, which waits for its input by JSPI (the
#         probe `jspi'). In a browser without it, clang: its errors and warnings
#         with its fix-its, and hover, completion and signatures from its code
#         completion.
#   run   `run' (compile, link, run), and what clang says and makes on the way:
#         its messages, the WebAssembly, LLVM's IR and the preprocessed source,
#         each an output. A program that has no input text asks the reader for each
#         line where the browser can suspend it (JSPI: the first of its two variants).
# Two, not one, so that a program that never ends restarts the runner and not
# the editor's diagnostics.
#
# A program may use WebAssembly's exceptions in their standard form (C++'s
# `throw', C's `longjmp'), which the probe `exnref' asks for. The policy is
# `wasm'. No thread, no network; its files are in memory.
#
# To move to another LLVM: _cc/toolchain.nix.
#
# Licences: LLVM (clang, lld, libc++, compiler-rt) is Apache-2.0 with LLVM's
# exception, but for a few sources: its regular expressions are Spencer-94, its
# Unicode tables and conversions Unicode-DFS-2015 and -2016, libc++'s printing of
# numbers BSL-1.0, MD5 and SHA-1 in the public domain, others BSD, ISC and CC0.
# The C library is MIT, BSD, ISC and CC0 in parts, its mathematics SunPro. The
# grammars are MIT. Each is shipped beside the files, with the notices that only
# a source has.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/cc;
  toolchainFor = pkgs: import ./_cc/toolchain.nix { inherit pkgs lib; };
  files = import ./_files.nix;

  optimize = {
    id = "optimize";
    title = "Optimization";
    values = [
      {
        id = "o0";
        title = "none (-O0)";
      }
      {
        id = "o1";
        title = "some (-O1)";
      }
      {
        id = "o2";
        title = "full (-O2)";
      }
      {
        id = "os";
        title = "for size (-Os)";
      }
    ];
    default = "o1";
  };
  outputsOf =
    { trigger, timeoutMs }:
    let
      listing =
        id: title: options:
        {
          inherit id title;
          triggers = [ trigger ];
          kinds = [
            "application/vnd.playground.code+json"
            "text/x-ansi"
          ];
          inherit timeoutMs;
        }
        // lib.optionalAttrs (options != [ ]) { inherit options; };
    in
    [
      {
        id = "run";
        title = "Output";
        triggers = [ "run" ];
        takes = [
          "stdin"
          "argv"
        ];
        kinds = [ "text/x-ansi" ];
        inherit timeoutMs;
      }
      {
        id = "compile";
        title = "Compile";
        triggers = [ trigger ];
        kinds = [ "text/x-ansi" ];
        inherit timeoutMs;
      }
      (listing "wasm" "WebAssembly" [ optimize ])
      (listing "llvm-ir" "LLVM IR" [ optimize ])
      (listing "preprocessed" "Preprocessed" [ ])
      {
        id = "layout";
        title = "Memory layout";
        triggers = [ trigger ];
        kinds = [
          "image/svg+xml"
          "text/plain"
          "text/x-ansi"
        ];
        inherit timeoutMs;
      }
    ];

  languages = {
    c = {
      name = "C";
      description = "C23, compiled in your browser by clang, with its errors, warnings and fixes as you type, and the headers and sources beside the code. The program runs there too, as a 32-bit one (a long has 4 bytes). An overflow, an index outside a declared array, a null pointer, a division by zero or memory freed twice ends it with a message; a use after free, an index past what malloc gave or an uninitialised variable is not. See the WebAssembly, LLVM IR, preprocessed source and structs in memory.";
      aliases = [ "c23" ];
      extensions = [
        ".c"
        ".h"
      ];
      archives = [ "c.tar" ];
      modules = [ ];
      outputs = outputsOf {
        trigger = "change";
        timeoutMs = 60000;
      };
      examples = [
        {
          name = "What a computer keeps of 0.1";
          file = "float";
        }
        {
          name = "A fractal from x & y";
          file = "fractal";
        }
        {
          name = "Pointers: a new station on the way";
          file = "list";
        }
        {
          name = "Empty bytes in a struct";
          file = "layout";
        }
        {
          name = "Undefined behaviour: the clock of 2038";
          file = "undefined";
          status = "error";
        }
        {
          name = "A compile error: three mistakes in one line";
          file = "error";
          status = "error";
        }
        {
          name = "Files: a robot follows its route";
          file = "files";
          files = [
            "robot.h"
            "robot.c"
            "route.txt"
          ];
        }
        {
          name = "Input: a card number checks itself";
          file = "input";
          stdin = "examples/input.stdin";
        }
      ];
    };
    cpp = {
      name = "C++";
      description = "C++26, compiled in your browser by clang with libc++, with its errors, warnings and fixes as you type, and the headers and sources beside the code. The program runs there too, as a 32-bit one (a long has 4 bytes), with exceptions. An overflow, an index outside an array or a vector, a null pointer, a division by zero or memory freed twice ends it with a message; a use after delete, an invalid iterator or an uninitialised variable is not. See the WebAssembly, LLVM IR and objects in memory.";
      aliases = [
        "cxx"
        "cplusplus"
      ];
      extensions = [
        ".cpp"
        ".cc"
        ".cxx"
        ".hpp"
      ];
      archives = [
        "c.tar"
        "cpp.tar"
      ];
      # Marked lazy: the page fetches each when a text first says `import std;' (D189), and again at the
      # next run if the download failed.
      modules = [
        "std.pcm"
        "std.compat.pcm"
      ];
      # Its headers take longer than a pause in typing.
      outputs = outputsOf {
        trigger = "demand";
        timeoutMs = 90000;
      };
      examples = [
        {
          name = "A doughnut in the light of a lamp";
          file = "doughnut";
        }
        {
          name = "A variant: what a rover reports";
          file = "variant";
        }
        {
          name = "Objects in memory";
          file = "layout";
        }
        {
          name = "Exceptions: a door that always closes";
          file = "exceptions";
        }
        {
          name = "Out of bounds: an endless countdown";
          file = "bounds";
          status = "error";
        }
        {
          name = "A compile error: two texts joined";
          file = "error";
          status = "error";
        }
        {
          name = "Files: a map of stars";
          file = "files";
          files = [
            "sky.hpp"
            "sky.cpp"
            "stars.txt"
          ];
        }
        {
          name = "Input: how a fax counts dots";
          file = "input";
          stdin = "examples/input.stdin";
        }
      ];
    };
  };

  mkPackage =
    id: pkgs:
    let
      language = languages.${id};
      toolchain = toolchainFor pkgs;
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) cc-grammars cc-workers;
      variant = name: program: {
        runtime = "wasm";
        entry = "${name}.js";
        files = [
          "${name}.js"
          program
          "config.json"
        ]
        ++ language.archives
        ++ map (path: {
          inherit path;
          lazy = true;
        }) language.modules;
        policy = "wasm";
      };
      source = {
        inherit (language)
          name
          description
          aliases
          extensions
          outputs
          ;
        readsFiles = true;
        version = "LLVM ${toolchain.version}";
        grammar = {
          scopeName = "source.${id}";
          path = "${id}.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "//";
            block = [
              "/*"
              "*/"
            ];
          };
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
              (variant "clangd" "clangd.wasm" // { probes = [ "jspi" ]; })
              (
                variant "lsp" "llvm.wasm"
                // {
                  probes = [ "exnref" ];
                  lacks = [
                    "definitions and references"
                    "rename and formatting"
                    "inlay hints"
                  ];
                }
              )
            ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            # The same worker twice: where the browser can suspend a program (JSPI), it asks the
            # reader for a line; elsewhere the page says that it cannot.
            variants = [
              (
                variant "run" "llvm.wasm"
                // {
                  probes = [
                    "exnref"
                    "jspi"
                  ];
                  features = [ "input" ];
                }
              )
              (variant "run" "llvm.wasm" // { probes = [ "exnref" ]; })
            ];
          }
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.${id}";
            expected.run = "examples/${e.file}.expected";
          }
          // lib.intersectAttrs {
            status = null;
            stdin = null;
          } e
          // lib.optionalAttrs (e ? files) {
            files = map (path: {
              inherit path;
              source = "examples/${path}";
            }) e.files;
          }
        ) language.examples;
        license = "(MIT OR Apache-2.0) AND Apache-2.0 WITH LLVM-exception AND MIT AND BSD-2-Clause AND BSD-3-Clause AND BSL-1.0 AND CC0-1.0 AND ISC AND Spencer-94 AND SunPro AND Unicode-DFS-2015 AND Unicode-DFS-2016 AND LicenseRef-Public-Domain";
      };
      config = pkgs.writeText "config.json" (
        builtins.toJSON {
          inherit id;
          inherit (toolchain) version;
        }
      );
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${cc-workers}/{clangd,lsp,run}.js $out/
        cp ${toolchain.llvm}/bin/llvm.wasm ${toolchain.clangd}/bin/clangd.wasm $out/
        cp ${lib.concatMapStringsSep " " (a: "${toolchain.files}/${a}") language.archives} $out/
        ${lib.concatMapStrings (m: "cp ${toolchain.modules}/${m} $out/\n") language.modules}
        cp ${config} $out/config.json
        cp ${toolchain.licenses}/* $out/
        cp ${cc-grammars}/${id}.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ id ])} $out/${id}.tmLanguage.LICENSE
        cp ${root}/examples/${id}/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; };
in
{
  flake.engines = lib.mapAttrs (id: _: cp.mkEngine id (pkgs: { }: mkPackage id pkgs)) languages;

  perSystem =
    { config, pkgs, ... }:
    let
      toolchain = toolchainFor pkgs;
      packages = lib.mapAttrs (id: _: mkPackage id pkgs) languages;
      checks = {
        c = {
          # What the preprocessor refuses too.
          invalid.text = "#include <missing.h>\nint main(void) {}\n";
          diagnostic.text = "int main(void) { return x; }\n";
          hover = {
            text = "#include <stdio.h>\nint main(void) { puts(\"hi\"); }\n";
            line = 1;
            character = 19;
            contains = "int puts(const char *)";
          };
          completion = {
            text = "#include <stdio.h>\nint main(void) { put }\n";
            line = 1;
            character = 20;
            label = "puts";
          };
          documentContext = {
            text = "#include \"shapes/area.h\"\nint main(void) { return area(2) - 4; }\n";
            files = [
              {
                name = "shapes/area.h";
                text = "static inline int area(int side) { return side * side; }\n";
              }
            ];
          };
        };
        cpp = {
          invalid.text = "#include <missing>\nint main() {}\n";
          diagnostic.text = "int main() { return x; }\n";
          hover = {
            text = "#include <vector>\nint main() { std::vector<int> v; v.push_back(1); }\n";
            line = 1;
            character = 38;
            contains = "void push_back(";
          };
          completion = {
            text = "#include <vector>\nint main() { std::vector<int> v; v.pu }\n";
            line = 1;
            character = 37;
            label = "push_back";
          };
          documentContext = {
            text = "#include \"shapes/area.hpp\"\nint main() { return area(2) - 4; }\n";
            files = [
              {
                name = "shapes/area.hpp";
                text = "constexpr int area(int side) { return side * side; }\n";
              }
            ];
          };
        };
      };
    in
    {
      toolchains.llvm = {
        source = "https://github.com/llvm/llvm-project";
        languages = [
          "c"
          "cpp"
          "fortran"
          "llvm-ir"
          "arm64"
          "x86-64-gas"
        ];
        tag = "llvmorg-*";
      };
      # The C library and libc++ that a program is compiled against.
      toolchains.wasi-sdk = {
        source = "https://github.com/WebAssembly/wasi-sdk";
        languages = [
          "c"
          "cpp"
        ];
        version = toolchain.sdk;
        tag = "wasi-sdk-*";
      };

      packages = packages // {
        cc-clangd = toolchain.clangd;
        cc-files = toolchain.files;
        cc-llvm = toolchain.llvm;
        cc-modules = toolchain.modules;
        cc-src = toolchain.src;
        cc-sysroot = toolchain.sysroot;
        cc-tablegen = toolchain.tablegen;

        cc-grammars = config.npmTask {
          name = "cc-grammars";
          files = [ (root + "/grammar.ts") ];
          script = "node languages/cc/grammar.ts $TMPDIR/grammars";
          installPhase = "cp -r $TMPDIR/grammars $out";
        };
        cc-workers = config.npmTask {
          name = "cc-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            files.shared
            ../../languages/areas.ts
            ../../languages/chart.ts
            ../../languages/described.ts
            ../../languages/ended.ts
            ../../languages/program-module.ts
            ../../languages/native-server.ts
            ../../languages/show.ts
            ../../languages/wasi.ts
          ];
          script = "node languages/cc/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = lib.concatMapAttrs (id: package: {
        "${id}-conformance" = cp.checkLanguage pkgs package checks.${id};
        "${id}-files" = files.check config {
          inherit id package;
          directory = "cc";
          arguments = ".${id}";
        };
        "${id}-input" = config.npmTask {
          name = "${id}-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/cc/input.check.ts ${package}";
        };
        "${id}-behaviour" = config.npmTask {
          name = "${id}-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/cc/behaviour.check.ts ${id} ${package}";
        };
      }) packages;
    };
}
