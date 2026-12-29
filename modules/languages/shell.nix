# The shell language package (languages/shell, docs/plan.md L39): scripts in Bash's language, run
# by Bashkit, a reimplementation of Bash and the usual text tools in Rust, with ShellCheck's
# findings as the reader types.
#
#   engines.shell pkgs { id ? ; name ? ; aliases ? }
#       The package directory built by `lib.mkLanguage'.
#   packages.shell
#       That.
#   packages.shell-engine
#       shell_engine.wasm: languages/shell/engine (a crate of this repository) on the `bashkit'
#       crate, built by crane for wasm32-unknown-unknown, with the list of every crate it links
#       and their licences.
#   packages.shell-glue
#       That, run through wasm-bindgen (`--target no-modules') and `wasm-opt -Oz':
#       shell_engine.js and shell_engine_bg.wasm.
#   packages.shell-shellcheck
#       shellcheck.wasm, by GHC's WebAssembly backend (_shell/shellcheck.nix).
#   packages.shell-workers, packages.shell-help, packages.shell-grammar
#       lsp.js and run.js; help.json, each command's own `--help' (languages/shell/help.ts);
#       Shiki's shell grammar with its licence.
#   checks.shell-conformance
#       The conformance kit: a finding, hover, completion, every example, cancellation.
#   checks.shell-input
#       Standard input, arguments and the files beside the code reach the script
#       (languages/shell/input.check.ts).
#   checks.shell-behaviour
#       What the kit does not ask (languages/shell/check.ts): the order of the two streams, the
#       exit status, the files left, ShellCheck's fixes, the commands that must be absent, deep
#       recursion, scripts whose standard output and status are GNU Bash's, and what is refused
#       with a message.
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   ShellCheck, one instance per check, and hover and completion from help.json and a scan
#         of the text. It runs nothing of the script.
#   run   `run' (a fresh shell per run) and `check' (ShellCheck's findings as an output).
#
# What is pinned and why:
#   - Bashkit 0.25.0, the crate of that release on crates.io, with the features its project's own
#     browser build takes (its crates/bashkit-wasm), time zones added. Its npm package was not
#     taken: it gives no way to raise the shell's limits or to take commands out.
#   - _shell/bashkit.patch, on that crate. The limits meant for a host of many tenants are raised
#     (calls 16 deep, `{1..10000}', 100,000 lines of `seq'), as here the host ends a long run and a
#     worker is one reader's, and a brace expansion past them is an error. What gave a wrong result
#     in silence gives Bash's or is refused aloud: `BASH_SOURCE' was empty in the script itself,
#     `a=(1' and `${x' were taken as closed, `cp -i' and other options were ignored, `date' counted
#     a month as 30 days, `seq 0 0.1 0.3' stopped at 0.2, `xargs' told only of its last command's
#     failure, an array made from another (`b=("${a[@]%.txt}")') had one element, `"${v//a/\\}"'
#     doubled the backslash, a `${x}' inside another or in `$((x))', and an expansion as an
#     associative array's key, was taken for empty, `x=${1:-"who?"}' gave `who\?',
#     `[[ x =~ $a" "$b ]]' looked for a dollar sign, and `[[ x =~ " > " ]]' for the end of a word.
#     No advice follows `command not found', which names features of the crate; and no text of BusyBox's
#     (GPL-2.0-only) is left, the help of `busybox', a command the engine leaves out. An option that
#     a builtin or `timeout' or `file' does not know is named, and a syntax error without a place
#     gets the line it was met on.
#   - _shell/bashkit-input.patch, on top: a command that reads the shell's input uses it up, so that
#     `{ sed 1d; cat; } < f' and a pipeline in a `while read' loop work, and `source lib < f' reads
#     `f'. It stands alone so that a Bashkit it does not fit can go without it: docs/plan.md L39
#     says what is lost.
#   - The compiler is rust-overlay's stable 1.100.1 with the wasm32 target, as the other Rust
#     packages.
#   - Cargo.lock starts from Bashkit's own, and records wasm-bindgen 0.2.130, the version
#     nixpkgs' wasm-bindgen-cli has; shell-glue fails if they ever differ. To move to a newer
#     Bashkit: change the version in engine/Cargo.toml, copy the release's Cargo.lock beside it,
#     run `cargo metadata' (which drops what the crate does not need), and `cargo update
#     --precise' wasm-bindgen with js-sys and wasm-bindgen-futures; then rebase the two patches.
#
# Licences: Bashkit is MIT, but the help of many of its commands repeats the GNU tools' own, so
# the module and help.json count as GPL-3.0-or-later (_shell/texts.NOTICE, shipped as
# shell.TEXTS.txt; it names jq's and uutils' texts too). Its codec of bzip2 is under
# bzip2-1.0.6. ShellCheck is GPL-3.0-or-later (a bundled toolchain). shell.SOURCE.txt says where the
# source of both and of what ShellCheck links is, and ends with the patches of Bashkit (_source.nix).
# ShellCheck's Hackage packages and GHC's runtime are BSD-3-Clause, BSD-2-Clause, MIT and ISC, GMP LGPL-3.0-or-later, wasi-libc with musl
# MIT (one of the licences it offers), libffi-wasm MIT. The grammar is Shiki's (MIT). The WASI
# implementation is browser_wasi_shim (MIT OR Apache-2.0), fetched by hash by
# modules/languages/koka.nix.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/shell;
  engine = root + "/engine";
  toolchainVersion = "1.100.1";

  lock = builtins.fromTOML (builtins.readFile (engine + "/Cargo.lock"));
  locked = name: (lib.findFirst (p: p.name == name) null lock.package).version;
  bashkitVersion = locked "bashkit";
  bashkitPatches = [
    ./_shell/bashkit.patch
    ./_shell/bashkit-input.patch
  ];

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
      "application/vnd.playground.tree+json"
      "application/vnd.playground.diagnostics+json"
    ];
    timeoutMs = 30000;
  };

  checkOutput = {
    id = "check";
    title = "ShellCheck";
    triggers = [ "change" ];
    kinds = [
      "application/vnd.playground.diagnostics+json"
      "text/plain"
    ];
    timeoutMs = 30000;
  };

  example =
    name: file: extra:
    {
      inherit name;
      path = "examples/${file}.sh";
      expected = "examples/${file}.expected";
    }
    // extra;

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        shell-glue
        shell-notices
        shell-shellcheck
        shell-workers
        shell-help
        shell-grammar
        koka-shim
        ;
      outputs = [
        runOutput
        checkOutput
      ];
      source = {
        name = "Shell";
        version = "Bashkit ${bashkitVersion}";
        description = "Shell scripts in Bash's language, with pipes, redirections, arrays, functions and the usual tools (grep, sed, awk, sort, find, xargs, jq and more) on files in memory. They run in your browser in Bashkit, a reimplementation of Bash, not GNU Bash itself. ShellCheck comments on the script as you type.";
        aliases = [
          "bash"
          "sh"
        ];
        extensions = [
          ".sh"
          ".bash"
        ];
        readsFiles = true;
        grammar = {
          scopeName = "source.shell";
          path = "shell.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
          quotes = [
            "\""
            "'"
          ];
          indentAfter = [
            "then"
            "do"
            "else"
            "in"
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
                  "shellcheck.wasm"
                  "help.json"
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
                  "shell_engine_bg.wasm"
                  "shellcheck.wasm"
                  "config.json"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          (example "Which words rhyme" "rhymes" { })
          (example "Photos that are there twice: an array" "photos" { })
          (example "A backup of what is new: files" "backup" { })
          (example "Which bus is late the most: a table from a file" "late" {
            files = [
              {
                path = "late.csv";
                source = "examples/late.csv";
              }
            ];
          })
          (example "What ShellCheck sees: a name without quotes" "quotes" {
            status = "error";
            expected = {
              run = "examples/quotes.expected";
              check = "examples/quotes.check.expected";
            };
          })
          (example "Input: subtitles, two seconds later" "input" {
            stdin = "examples/input.stdin";
          })
        ];
        license = "(MIT OR Apache-2.0) AND MIT AND GPL-3.0-or-later AND LGPL-3.0-or-later AND BSD-3-Clause AND BSD-2-Clause AND ISC AND Zlib AND Unicode-3.0 AND bzip2-1.0.6 AND Apache-2.0 AND SunPro AND Apache-2.0 WITH LLVM-exception";
      };
      src = pkgs.runCommand "playground-shell-files" { } ''
        mkdir -p $out/examples
        cp ${shell-workers}/{lsp,run}.js $out/
        cp ${shell-glue}/shell_engine_bg.wasm $out/
        cp ${shell-help}/help.json $out/
        cp ${shell-shellcheck}/* ${shell-shellcheck.licences}/* $out/
        cp ${./_shell/bashkit.LICENSE} $out/bashkit.LICENSE
        cp ${./_shell/bashkit.NOTICE} $out/bashkit.NOTICE
        substitute ${./_shell/texts.NOTICE} $out/shell.TEXTS.txt --subst-var-by version ${bashkitVersion}
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/shell.nix";
            parts = [
              {
                name = "Bashkit ${bashkitVersion}, whose texts are in part the GNU tools' (shell.TEXTS.txt)";
                licence = "GPL-3.0-or-later";
                url = "https://static.crates.io/crates/bashkit/bashkit-${bashkitVersion}.crate";
              }
              {
                name = "ShellCheck ${shell-shellcheck.version}";
                licence = "GPL-3.0-or-later";
                url = "https://hackage.haskell.org/package/ShellCheck-${shell-shellcheck.version}";
              }
              {
                name = "Each package of Hackage that shellcheck.THIRD-PARTY-NOTICES names";
                licence = "its licence there";
                url = "https://hackage.haskell.org/package/<name>-<version>";
              }
              {
                name = "GMP 6.3.0";
                licence = "LGPL-3.0-or-later";
                url = "https://gmplib.org/download/gmp/gmp-6.3.0.tar.xz";
              }
            ];
            changes = bashkitPatches;
          }
        } $out/shell.SOURCE.txt
        cp ${shell-notices}/* $out/
        cp ${shell-grammar}/* $out/
        cp ${
          (import ./_grammar-notice.nix { inherit pkgs; } [ "shellscript" ])
        } $out/shell.tmLanguage.LICENSE
        cp ${koka-shim}/LICENSE-MIT $out/browser_wasi_shim.LICENSE-MIT
        cp ${koka-shim}/LICENSE-APACHE $out/browser_wasi_shim.LICENSE-APACHE
        cp ${
          pkgs.writeText "config.json" (
            builtins.toJSON {
              version = bashkitVersion;
            }
          )
        } $out/config.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "shell";
      inherit src source;
    };
in
{
  flake.engines.shell = cp.mkEngine "shell" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      shell = mkPackage pkgs;

      rustBin = inputs.rust-overlay.lib.mkRustBin { } pkgs;
      toolchain = rustBin.stable.${toolchainVersion}.minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
      };
      craneLib = (inputs.crane.mkLib pkgs).overrideToolchain toolchain;

      cargoVendorDir = craneLib.vendorCargoDeps {
        cargoLock = engine + "/Cargo.lock";
        overrideVendorCargoPackage =
          p: drv:
          if p.name == "bashkit" then
            drv.overrideAttrs (old: {
              patches = (old.patches or [ ]) ++ bashkitPatches;
              # No fuzz: a hunk whose context has changed fails instead of landing elsewhere.
              patchFlags = [
                "-p1"
                "-F0"
              ];
            })
          else
            drv;
      };
    in
    {
      toolchains.bashkit = {
        source = "crate:bashkit";
        languages = [ "shell" ];
        tag = "*";
      };
      toolchains.shellcheck = {
        source = "https://github.com/koalaman/shellcheck";
        languages = [ "shell" ];
        version = config.packages.shell-shellcheck.version;
      };

      packages = {
        inherit shell;

        shell-shellcheck = import ./_shell/shellcheck.nix { inherit inputs lib pkgs; };

        shell-engine = craneLib.mkCargoDerivation {
          pname = "shell-engine";
          version = bashkitVersion;
          src = lib.fileset.toSource {
            root = engine;
            fileset = lib.fileset.unions [
              (engine + "/Cargo.toml")
              (engine + "/Cargo.lock")
              (engine + "/build.rs")
              (engine + "/src")
            ];
          };
          inherit cargoVendorDir;
          cargoArtifacts = null;
          strictDeps = true;
          doCheck = false;
          CARGO_BUILD_TARGET = "wasm32-unknown-unknown";
          CARGO_BUILD_RUSTFLAGS = cp.rustRemapFlags { inherit toolchain cargoVendorDir; };
          buildPhaseCargoCommand = "cargoWithProfile build --lib --locked";
          doInstallCargoArtifacts = false;
          installPhaseCommand = ''
            mkdir $out
            cp target/wasm32-unknown-unknown/release/shell_engine.wasm $out/
          '';
        };

        shell-notices = import ./_crates/notices.nix { inherit pkgs; } {
          name = "shell";
          inherit toolchain;
          program = config.packages.shell-engine;
        };

        # wasm-bindgen writes the glue. It must be the version of the crate the module was built
        # with. The `wasm-opt' flags are the features rustc's target and Bashkit's own build turn on.
        shell-glue =
          pkgs.runCommand "shell-glue"
            {
              nativeBuildInputs = [
                pkgs.binaryen
                pkgs.wasm-bindgen-cli
              ];
            }
            ''
              [ "$(wasm-bindgen --version)" = "wasm-bindgen ${locked "wasm-bindgen"}" ] || {
                echo "wasm-bindgen-cli is $(wasm-bindgen --version), Cargo.lock has ${locked "wasm-bindgen"}" >&2
                exit 1
              }
              mkdir work $out
              wasm-bindgen --target no-modules --no-typescript --out-dir work \
                ${config.packages.shell-engine}/shell_engine.wasm
              wasm-opt -Oz --enable-bulk-memory --enable-multivalue --enable-mutable-globals \
                --enable-nontrapping-float-to-int --enable-reference-types --enable-sign-ext \
                work/shell_engine_bg.wasm -o $out/shell_engine_bg.wasm
              cp work/shell_engine.js $out/
            '';

        shell-help = config.npmTask {
          name = "shell-help";
          files = [
            (root + "/engine.ts")
            (root + "/files.ts")
            (root + "/help.ts")
          ];
          script = ''
            mkdir -p $TMPDIR/help
            node languages/shell/help.ts ${config.packages.shell-glue}/shell_engine.js \
              ${config.packages.shell-glue}/shell_engine_bg.wasm $TMPDIR/help/help.json
          '';
          installPhase = "cp -r $TMPDIR/help $out";
        };

        shell-workers = config.npmTask {
          name = "shell-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix "check.ts" f.name
            ) root)
            ../../languages/ended.ts
            ../../languages/own-names.ts
            (root + "/shellcheck.ts")
          ];
          script = ''
            mkdir -p $TMPDIR/workers languages/shell/node_modules/@bjorn3
            ln -s ${config.packages.koka-shim} languages/shell/node_modules/@bjorn3/browser_wasi_shim
            node languages/shell/build.ts $TMPDIR/workers ${config.packages.shell-glue}/shell_engine.js
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        shell-grammar = config.npmTask {
          name = "shell-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/shell/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
      };

      checks = {
        shell-conformance = cp.checkLanguage pkgs shell {
          invalid.text = "if true; then\n  echo yes\n";
          diagnostic.text = "name=$1\necho $name\n";
          definition = {
            text = "double() { echo $(($1 * 2)); }\ndouble 2\n";
            line = 1;
            character = 2;
            target = {
              line = 0;
              character = 0;
            };
          };
          hover = {
            text = "printf '%s\\n' a b | sort -r\n";
            line = 0;
            character = 22;
            contains = "sort [OPTION]... [FILE]...";
          };
          completion = {
            text = "greet() { echo hi; }\ngre\n";
            line = 1;
            character = 3;
            label = "greet";
          };
          waits.text = ''
            echo one
            sleep 0.1
            echo two
          '';
        };

        shell-input = config.npmTask {
          name = "shell-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/shell/input.check.ts ${shell}";
        };

        shell-behaviour = config.npmTask {
          name = "shell-behaviour";
          full = true;
          files = [
            (root + "/check.ts")
            (root + "/scripts")
          ];
          script = "node languages/shell/check.ts ${shell}";
        };
      };
    };
}
