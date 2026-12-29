# The Zig language package (languages/zig; docs/plan.md L43): Zig's own compiler and its language server
# ZLS in the browser. The compiler makes WebAssembly of the reader's program without LLVM, and the
# program runs there.
#
#   engines.zig pkgs { libraries ? [ ]; sources ? { }; }
#                             the package directory built by `lib.mkLanguage'. `libraries' are
#                             packages of Zig, each the directory with its `build.zig', and those they
#                             need; `sources' the site's own modules by name (./_libraries.nix). Their
#                             build scripts run here, and each module must compile
#                             (languages/zig/libraries.ts)
#   packages.zig              that, without any
#   packages.zig-{compiler,library,server,licenses}
#                             zig.wasm, library.tar and zls.wasm (_zig/toolchain.nix)
#   packages.zig-printer      printer.wasm: wasm-tools' printer of WebAssembly's text
#                             (languages/zig/printer, a crate), with the licences of its crates
#   packages.zig-workers      lsp.js and run.js (languages/zig/build.ts)
#   packages.zig-grammar      Shiki's grammar with its licence
#   checks.zig-conformance    the conformance kit: a type error, hover, completion, a definition, the
#                             files beside the code, input, every example, cancellation
#   checks.zig-behaviour      input and arguments, how a failing program says where, the tests' verdicts,
#                             every output, hidden lines, programs that run at once and one after the
#                             other, the editor (languages/zig/behaviour.check.ts)
#   checks.zig-libraries      a published package and a module of a site's own, in a program and in the
#                             editor; a module with an error stops the build (./_libraries-check.nix)
#
# Two workers (the framework's docs/protocol.md §3), both with the same compiler:
#   lsp   ZLS, and the compiler for the errors that need types
#   run   `run' (compile, run), `check' (the document's tests), and what Zig makes on the way, each an
#         output: its two intermediate forms ZIR and AIR, and the WebAssembly
# Two, not one, so that a program that never ends restarts the runner and not the editor.
#
# One thread, no network; a program's files are in its memory and go with it. A program that reads and
# has no input text asks the reader for each line where the browser can suspend it (JSPI: the first
# variant of `run', which declares `input'); in another it is at the end of its input, and a page with
# the input field says that the input must be typed before Run (the second variant).
#
# To move to a newer Zig: nixpkgs has it and the ZLS that fits it; the patches apply without fuzz or
# stop the build.
#
# Licences, each shipped beside the files: Zig, its library and ZLS are MIT; parts of the library are
# ported from musl (MIT), Go (BSD-3-Clause) and LLVM (Apache-2.0 WITH LLVM-exception). wasm-tools are
# Apache-2.0 WITH LLVM-exception, too, by one of their three licences. The grammar is MIT.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  id = "zig";
  root = ../../languages/zig;
  toolchainFor = pkgs: import ./_zig/toolchain.nix { inherit pkgs lib; };
  rustVersion = "1.100.1";
  tests = import ./_tests.nix;

  program = {
    triggers = [ "run" ];
    timeoutMs = 60000;
  };
  listing = id: title: {
    inherit id title;
    triggers = [ "change" ];
    kinds = [
      "application/vnd.playground.code+json"
      "text/x-ansi"
    ];
    timeoutMs = 60000;
  };
  outputs = [
    (
      program
      // {
        id = "run";
        title = "Output";
        takes = [
          "stdin"
          "argv"
        ];
        kinds = [ "text/x-ansi" ];
      }
    )
    # Its verdicts, and as text the compiler's errors and what the tests print.
    (
      tests.output program.timeoutMs
      // {
        kinds = [
          "application/vnd.playground.verdicts+json"
          "text/x-ansi"
        ];
      }
    )
    (listing "wasm" "WebAssembly")
    (listing "air" "AIR")
    (listing "zir" "ZIR")
  ];

  examples = [
    {
      name = "A checksum whose table the compiler makes";
      file = "checksum";
      shows = [ "run" ];
    }
    {
      name = "A colour in two bytes";
      file = "colour";
      shows = [ "run" ];
    }
    {
      name = "Tests: words in Morse code";
      file = "tests";
      shows = [ "check" ];
    }
    {
      name = "Input: how long does the download take?";
      file = "input";
      stdin = "examples/input.stdin";
      shows = [ "run" ];
    }
    {
      name = "Files: a sign for the door";
      file = "files";
      files = [
        "font.zig"
        "font.txt"
      ];
      shows = [ "run" ];
    }
    {
      name = "An error and its way: out of fuel";
      file = "errors";
      shows = [
        "run"
        "check"
      ];
      status = "error";
    }
  ];

  mkZigEngine =
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      toolchain = toolchainFor pkgs;
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system})
        zig-grammar
        zig-notices
        zig-printer
        zig-workers
        ;
      added = import ./_libraries.nix { inherit lib pkgs; } {
        language = id;
        inherit libraries sources;
        kind = "the directory of a package of Zig, as nixpkgs has no set of them to find a name in";
        nativeBuildInputs = [ pkgs.zig ];
        scripts = [
          ../../languages/cc/commands.ts
          ../../languages/cc/tar.ts
          ../../languages/wasi.ts
          (root + "/compiler/modules.zig")
          (root + "/compiler.ts")
          (root + "/libraries.ts")
          (root + "/messages.ts")
          (root + "/places.ts")
          (root + "/source.ts")
        ];
        arguments = [
          "${toolchain.compiler}/zig.wasm"
          "${toolchain.library}/library.tar"
        ];
      };
      variant = name: files: {
        runtime = "wasm";
        entry = "${name}.js";
        files = [
          "${name}.js"
          "zig.wasm"
          "library.tar"
        ]
        ++ files
        ++ added.files [ ".pack" ];
        policy = "wasm";
      };
      runFiles = [
        "config.json"
        "printer.wasm"
      ];
      source = {
        name = "Zig";
        description = "Zig ${lib.versions.majorMinor toolchain.version}, compiled in your browser by Zig itself, with errors, hover and completion as you type and formatting. The program runs there too, in Debug mode: an overflow, an index outside a slice and a wrong field of a union end it with a message and the place, and an error that leaves `main` shows the way it took. Tests give a list of verdicts. See the WebAssembly beside the code, and Zig's own forms of a program, ZIR and AIR.";
        aliases = [ ];
        extensions = [ ".zig" ];
        readsFiles = true;
        inherit outputs;
        inherit (toolchain) version;
        grammar = {
          scopeName = "source.zig";
          path = "zig.tmLanguage.json";
        };
        editor = {
          comments.line = "//";
          quotes = [
            "\""
            "'"
          ];
          indentUnit = "    ";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [ (variant "lsp" [ "zls.wasm" ]) ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            # The same worker twice: where the browser can suspend a program (JSPI), it asks the
            # reader for a line; elsewhere the page says that it cannot.
            variants = [
              (
                variant "run" runFiles
                // {
                  probes = [ "jspi" ];
                  features = [ "input" ];
                }
              )
              (variant "run" runFiles)
            ];
          }
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.zig";
            expected = lib.genAttrs e.shows (
              output: "examples/${e.file}${lib.optionalString (output != "run") ".${output}"}.expected"
            );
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
        ) examples;
        license = "(MIT OR Apache-2.0) AND MIT AND BSD-3-Clause AND Apache-2.0 WITH LLVM-exception AND SunPro";
      };
      config = pkgs.writeText "config.json" (
        builtins.toJSON {
          inherit (toolchain) version;
        }
      );
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${toolchain.compiler}/zig.wasm ${toolchain.library}/library.tar $out/
        cp ${toolchain.server}/zls.wasm $out/
        cp ${zig-printer}/* ${zig-notices}/* $out/
        cp -r ${added.built}/. $out/
        cp ${zig-workers}/{lsp.js,run.js} $out/
        cp ${config} $out/config.json
        cp ${toolchain.licenses}/* $out/
        cp ${zig-grammar}/zig.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "zig" ])} $out/zig.tmLanguage.LICENSE
        cp ${root + "/examples"}/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; }
    // {
      libraries = added.built;
    };
in
{
  flake.engines.${id} = cp.mkEngine id mkZigEngine;

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkZigEngine pkgs { };
      toolchain = toolchainFor pkgs;

      rust = (inputs.rust-overlay.lib.mkRustBin { } pkgs).stable.${rustVersion}.minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
      };
      craneLib = (inputs.crane.mkLib pkgs).overrideToolchain rust;
      printer = root + "/printer";
      cargoVendorDir = craneLib.vendorCargoDeps { cargoLock = printer + "/Cargo.lock"; };

      # By its authors, MIT, one of the packages that ZLS is made with: for a check only.
      diffz = pkgs.runCommand "diffz-0.0.1" { } ''
        mkdir $out
        tar xzf ${pkgs.zls.zigDeps}/diffz-0.0.1-*.tar.gz -C $out --strip-components=1
      '';
    in
    {
      toolchains.zig = {
        source = "https://codeberg.org/ziglang/zig";
        tag = "*";
      };

      packages = {
        ${id} = package;
        zig-compiler = toolchain.compiler;
        zig-library = toolchain.library;
        zig-server = toolchain.server;
        zig-licenses = toolchain.licenses;

        zig-printer = craneLib.mkCargoDerivation {
          pname = "zig-playground-printer";
          version = "0.1.0";
          src = lib.fileset.toSource {
            root = printer;
            fileset = printer;
          };
          inherit cargoVendorDir;
          cargoArtifacts = null;
          strictDeps = true;
          doInstallCargoArtifacts = false;
          doCheck = false;
          CARGO_BUILD_TARGET = "wasm32-unknown-unknown";
          CARGO_BUILD_RUSTFLAGS = cp.rustRemapFlags {
            toolchain = rust;
            inherit cargoVendorDir;
          };
          buildPhaseCargoCommand = "cargoWithProfile build --lib --locked";
          installPhaseCommand = ''
            mkdir $out
            cp target/wasm32-unknown-unknown/release/zig_playground_printer.wasm $out/printer.wasm
          '';
        };

        zig-notices = import ./_crates/notices.nix { inherit pkgs; } {
          name = "printer";
          toolchain = rust;
          program = config.packages.zig-printer;
        };

        zig-grammar = config.npmTask {
          name = "zig-grammar";
          files = [ (root + "/grammar.ts") ];
          script = "node languages/zig/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        zig-workers = config.npmTask {
          name = "zig-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            tests.shared
            ../../languages/ended.ts
            ../../languages/cc/commands.ts
            ../../languages/cc/tar.ts
            ../../languages/wasi.ts
            ../../languages/libraries.ts
            ../../languages/pack.ts
            ../../languages/program-module.ts
            ../../languages/native-server.ts
          ];
          script = "node languages/zig/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        "${id}-conformance" = cp.checkLanguage pkgs package {
          invalid.text = "pub fn main() void {\n    const = 1;\n}\n";
          diagnostic.text = "pub fn main() void {\n    const n: u8 = \"one\";\n    _ = n;\n}\n";
          hover = {
            text = "const std = @import(\"std\");\n\npub fn main() void {\n    std.debug.print(\"{d}\\n\", .{1});\n}\n";
            line = 3;
            character = 16;
            contains = "fn print(comptime fmt: []const u8, args: anytype) void";
          };
          completion = {
            text = "const std = @import(\"std\");\n\npub fn main() void {\n    std.debug.pr\n}\n";
            line = 3;
            character = 16;
            label = "print";
          };
          definition = {
            text = "fn one() u8 {\n    return 1;\n}\n\npub fn main() void {\n    _ = one();\n}\n";
            line = 5;
            character = 9;
            target.line = 0;
          };
          documentContext = {
            setup = "const std = @import(\"std\");";
            text = "const words = @import(\"words.zig\");\n\npub fn main() void {\n    std.debug.print(\"{s}\\n\", .{words.hello});\n}\n";
            files = [
              {
                name = "words.zig";
                text = "pub const hello = \"Hello\";\n";
              }
            ];
          };
          waits.text = "const std = @import(\"std\");\n\npub fn main(init: std.process.Init) !void {\n    std.debug.print(\"one\\n\", .{});\n    try init.io.sleep(.fromMilliseconds(300), .awake);\n    std.debug.print(\"two\\n\", .{});\n}\n";
        };
        "${id}-behaviour" = config.npmTask {
          name = "zig-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/zig/behaviour.check.ts ${package}";
        };
        "${id}-libraries" = import ./_libraries-check.nix { inherit config lib pkgs; } {
          language = id;
          package = self.engines.${id} pkgs {
            libraries = [ diffz ];
            sources.mine = root + "/fixtures/mine";
          };
          program = ''
            const std = @import("std");
            const diffz = @import("diffz");
            const mine = @import("mine");

            pub fn main(init: std.process.Init) !void {
                const differ = diffz.initDefault(init.io, init.gpa);
                var diffs = try differ.diff("a small text", "a smaller text", false, .none);
                defer diffz.deinitDiffList(init.gpa, &diffs);
                std.debug.print("{d} new, {d:.2}\n", .{ mine.added(diffs.items), mine.kelvin(100) });
            }
          '';
          prints = "2 new, 373.15\n";
          hover."kelvin(100" = "fn kelvin(celsius: f64) f64";
          completion."diffz.deinit" = "deinitDiffList";
          missing = {
            program = "const nothere = @import(\"nothere\");\n\npub fn main() void {\n    nothere.hello();\n}\n";
            message = "no module named 'nothere'";
          };
          refused = [
            {
              package = self.engines.${id} pkgs { sources.wrong = root + "/fixtures/wrong.zig"; };
              message = "wrong: Zig does not compile it:";
            }
            {
              package = self.engines.${id} pkgs { libraries = [ (pkgs.runCommand "empty" { } "mkdir $out") ]; };
              message = "empty: it has no build.zig and build.zig.zon, which a package of Zig has";
            }
          ];
        };
      };
    };
}
