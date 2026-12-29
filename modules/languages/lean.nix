# The Lean 4 language package (languages/lean, decision L23 in docs/plan.md):
#
#   packages.lean              the package directory: manifest.json, Shiki's Lean grammar with
#                              its licence, the symbols that a reader types by name
#                              (_symbols.nix), and the examples. Its one worker runs on a remote the
#                              site operates (the framework's D71, D99): no browser variant yet.
#                              `passthru.native` is the worker's entry (command, closure, limits),
#                              which `lib.mkRemoteEngines` and `paidia engines --native` take.
#                              `engines.lean pkgs { }`.
#   packages.lean-toolchain    Lean 4.37.1, nixpkgs' `lean4'
#   packages.lean-workspace    the Lake workspace the server runs in (_lean/workspace.nix)
#   packages.lean-i686         Lean built for i686, its library as 32-bit .olean files, and
#   packages.lean-wasm         Lean's Emscripten build (-pthread) on it: the toolchain of the
#                              browser variants, not a variant yet (_lean/wasm.nix); on
#                              x86_64-linux only
#   packages.lean-remote       remote.js, the worker for the remote, bundled, with the licences of
#                              what the jail holds
#   checks.lean-libraries      a package of nixpkgs and a module of the site's own, in a run and
#                              the editor (./_libraries-check.nix, through a loopback remote)
#   checks.lean-conformance    the conformance kit through a loopback remote (unsafe-process):
#                              a diagnostic, hover, completion, every example, cancellation
#   checks.lean-examples       what the kit does not ask: every example twice, the goals with
#                              tags, a tag's detail, what Lean still checks, input and arguments
#                              (languages/lean/verify.ts, through a loopback remote too)
#   checks.lean-tests          the verdicts on a page's proofs: a gap, an axiom, another statement, also
#                              through an imported module (languages/lean/tests.check.ts)
#   checks.lean-native         the oracle: each example's messages from `lean --json`, and
#                              `main`'s output from `lean --run`, equal the package's
#
# The worker is Lean's own server, started as Lean's editors start it: `lake serve` in a
# read-only Lake workspace (its watchdog and a file worker per document), behind an adapter
# (languages/lean/adapter.ts) that speaks the package protocol: LSP passes through,
# `$/lean/fileProgress` is what is still checked, the goals come from Lean's RPC with each
# subexpression a tag, in one RPC session per document. One worker serves `lsp` and
# `outputs`: the server holds the environment. A document that defines `main` is run by `lean --run`,
# a process of its own (program.ts). `check` judges a page's proofs, also apart (judge.lean). The adapter imports nothing of Node, so a browser build of Lean
# (the framework's threaded variants) will serve it unchanged; only remote.ts and program.ts are
# Node's.
#
# The libraries are Lean's own: Init, Std and Lean. `engines.lean pkgs { libraries = [ "Cli" ];
# sources = { Mine = ./Mine; }; }' adds others (./_libraries.nix, docs/plan.md L62): names in
# nixpkgs' `leanPackages', each built by this Lean. nixpkgs has them for its own, older Lean, and
# some, such as Batteries, need the revision for this one: `libraries' may be a function of the set,
# `lean: [ (lean.batteries.overrideAttrs { version = …; src = …; }) ]'. And files and directories of
# Lean by the name `import' takes, which the build compiles (languages/lean/libraries.ts).
# `LEAN_PATH' has all of them, and the jail holds them.
#
# Why on a remote: every browser build of Lean needs threads (SharedArrayBuffer), and Lean's
# server spawns a process per document (the framework's D21). The jail's limits: 2 GiB of
# memory (Init and Std are mapped from the store: ~640 MB; the check of a page's proofs with `import Lean`: ~1.5 GB), 1200 CPU seconds, 330 processes
# and threads (`pids`), and `LEAN_NUM_THREADS` 2, with which a document takes about 11.
# `TZ` names a zone file: the server's log stamps local time, and a jail has no /etc/localtime.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/lean;
  # What a session may have of processes and threads, of which `lean-examples' takes three quarters at most.
  pids = 330;
  outputs = lib.importJSON (root + "/outputs.json");
  tests = import ./_tests.nix;
  source = lib.importJSON (root + "/source.json") // {
    inherit outputs;
  };

  # The symbols that a reader types by name: the table of Lean's extension for VS Code.
  symbolsSource = "https://github.com/leanprover/vscode-lean4";
  symbolsVersion = "0.0.247";
  symbolsFrom =
    pkgs:
    let
      raw = "https://raw.githubusercontent.com/leanprover/vscode-lean4/v${symbolsVersion}/lean4-unicode-input";
    in
    import ./_symbols.nix { inherit pkgs; } {
      id = "lean";
      table = pkgs.fetchurl {
        url = "${raw}/src/abbreviations.json";
        hash = "sha256-+l4xfU1IHIvxLWQ45Ik3aTHBhDjdCmivNoOky56StbA=";
      };
      licence = pkgs.fetchurl {
        url = "${raw}/LICENSE";
        hash = "sha256-aYSSIb+5AFPeITTvXm1UAoe0uYBiMmSS8flvXaaFUks=";
      };
      from = "${symbolsSource}/blob/v${symbolsVersion}/lean4-unicode-input/src/abbreviations.json";
    };

  mkPackage =
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) lean-remote;
      remote = import ./_remote.nix { inherit pkgs; };
      # Its packages are built by the same Lean: a compiled module is for one version.
      toolchain = pkgs.lean4;
      set = pkgs.leanPackages;
      needs = library: library.allLeanDeps or [ ];
      listed = lib.toList (if lib.isFunction libraries then libraries set else libraries);
      # What cannot be found stops the build with its name, in `added'.
      published = lib.unique (
        lib.concatMap (
          l:
          let
            library = if builtins.isString l then set.${l} or null else l;
          in
          lib.optionals (lib.isDerivation library) ([ library ] ++ needs library)
        ) listed
      );
      LEAN_PATH = lib.concatMapStringsSep ":" (l: "${l}/.lake/build/lib/lean") published;
      added = import ./_libraries.nix { inherit lib pkgs; } {
        language = "lean";
        libraries = listed;
        inherit sources set needs;
        setName = "pkgs.leanPackages";
        describe = library: {
          name = library.lakePackageName or (lib.getName library);
          version = lib.getVersion library;
          path = "${library}";
        };
        modules = "lean";
        scripts = [ (root + "/libraries.ts") ];
        arguments = [ "${toolchain}/bin/lean" ];
        setup = "export LEAN_PATH=${LEAN_PATH}";
      };
      workspace = import ./_lean/workspace.nix { inherit pkgs toolchain; };
      src = pkgs.runCommand "playground-lean-files" { } ''
        mkdir -p $out/examples
        cp ${root}/lean.tmLanguage.json ${root}/lean.tmLanguage.LICENSE.md $out/
        cp ${symbolsFrom pkgs}/* $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "lean";
      inherit src source;
      remote.lean = {
        # `lake serve` in the workspace, as Lean's editors start the server. It reports what it finds at
        # once, not 200 ms after an edit: the adapter bounds how often the page hears of it.
        command = [
          "${remote.nodejs}/bin/node"
          "${lean-remote}/remote.js"
          "${workspace}"
          "${toolchain}/bin/lake"
          "serve"
          "--"
          "-Dserver.reportDelayMs=0"
        ];
        closure = [
          lean-remote
          toolchain
          workspace
          pkgs.tzdata
          added.built
        ]
        ++ published;
        env = {
          inherit LEAN_PATH;
          PAIDIA_LIBRARIES = "${added.built}/libraries.json";
          LEAN_NUM_THREADS = "2";
          # A panic is told without a trace of the server's own files.
          LEAN_BACKTRACE = "0";
          # The server's log stamps local time; a jail has no /etc/localtime.
          TZ = ":${pkgs.tzdata}/share/zoneinfo/UTC";
        };
        limits = {
          memoryMiB = 2048;
          cpuSeconds = 1200;
          inherit pids;
        };
        # Lean's server and Init's import: about a second here; a cold page cache takes longer.
        startMs = 10000;
      };
    }
    // {
      libraries = added.built;
    };
in
{
  flake.engines.lean = cp.mkEngine "lean" mkPackage;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      lean = mkPackage pkgs { };
      toolchain = pkgs.lean4;
      wasm = import ./_lean/wasm.nix { inherit pkgs; };
      remote = import ./_remote.nix { inherit pkgs; };

      # What the jail holds beside Node: Lean, and the C compiler that `lake' names.
      notices = {
        parts = [
          toolchain
          # The solver and the packer of `.olean` files, each linked into Lean's `bin`.
          (pkgs.cadical.override { version = "3.0.1"; })
          pkgs.leangz
          pkgs.gmp
          pkgs.mpfr
          pkgs.libmpc
          pkgs.isl_0_20
          pkgs.pcre2
          pkgs.acl
          pkgs.attr
          (pkgs.tzdata // { src = lib.head pkgs.tzdata.srcs; })
        ];
        named =
          map
            (part: {
              inherit part;
              ids = [ "GPL-3.0-or-later" ];
            })
            [
              pkgs.bashNonInteractive
              pkgs.binutils-unwrapped
              pkgs.coreutils
              pkgs.gnugrep
            ]
          ++ [
            {
              part = pkgs.linuxHeaders;
              ids = [
                "GPL-2.0-only"
                "Linux-syscall-note"
              ];
            }
          ];
      };
    in
    {
      toolchains.lean.source = "https://github.com/leanprover/lean4";
      toolchains.lean-symbols = {
        source = symbolsSource;
        languages = [ "lean" ];
        version = symbolsVersion;
      };

      # No page of a site here (its host runs no server); a browser spec, through a remote.
      remotePackages = [ lean ];

      packages = {
        inherit lean;
        lean-toolchain = toolchain;
        lean-workspace = import ./_lean/workspace.nix { inherit pkgs toolchain; };

        lean-remote = config.npmTask {
          name = "lean-remote";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            (root + "/judge.lean")
            tests.shared
            ../../languages/ended.ts
            ../../languages/_remote/child.ts
            ../../languages/_remote/messages.ts
            ../../languages/_remote/stopped.ts
            ../../languages/_remote/build.ts
            ../../languages/gather.ts
            ../../languages/libraries.ts
          ];
          script = "node languages/_remote/build.ts languages/lean/remote.ts $TMPDIR/worker";
          installPhase = ''
            cp -r $TMPDIR/worker $out
            cp -r ${remote.notices "lean" { inherit (notices) parts named; }} $out/licenses
          '';
        };
      }
      # The browser variants' toolchain, not a variant yet (docs/plan.md L23): on x86-64 Linux
      # alone, the one system with an i686 package set.
      // lib.optionalAttrs (pkgs.stdenv.hostPlatform.system == "x86_64-linux") {
        inherit (wasm) lean-i686 lean-wasm;
      };

      checks = {
        lean-conformance = cp.checkLanguageRemote pkgs lean {
          diagnostic.text = "def x : Nat := \"no\"\n";
          hover = {
            text = "def x : Nat := 0\n#check x\n";
            line = 1;
            character = 7;
            contains = "Nat";
          };
          completion = {
            text = "def xyzzy : Nat := 1\n#check xyz\n";
            line = 1;
            character = 10;
            label = "xyzzy";
          };
          patienceMs = 120000;
          waits.text = ''
            #eval do
              IO.println "one"
              IO.sleep 100
              IO.println "two"
          '';
        };
      }
      # The remote is Linux's (modules/dev/remote.nix).
      // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
        lean-libraries = import ./_libraries-check.nix { inherit config lib pkgs; } {
          language = "lean";
          remote = true;
          package = self.engines.lean pkgs {
            libraries = [ "Cli" ];
            sources.Greeting = root + "/fixtures/Greeting";
          };
          program = ''
            import Cli
            import Greeting.Polite

            open Cli

            def said (_ : Parsed) : IO UInt32 := pure 0

            def cmd : Cmd := `[Cli|
              greet VIA said; ["1.0"]
              "Greets."
            ]

            #eval cmd.meta.name
            #eval Greeting.greet "Ada"
          '';
          prints = "\"greet\"\n\"Good day, Ada.\"\n";
          hover = {
            "greet \"Ada\"" = "Greets politely";
            "Parsed) :" = "Cli.Parsed";
          };
          completion."Greeting.gr" = "greet";
          missing = {
            program = "import Clo\n\n#eval 1\n";
            message = "unknown module Clo. This playground has Cli, Greeting.Polite, besides Lean's own";
          };
          refused = [
            {
              package = self.engines.lean pkgs { sources.Broken = root + "/fixtures/Broken.lean"; };
              message = "Broken: Broken.lean:2:20: ";
            }
          ];
        };

        lean-examples = config.remoteTask {
          name = "lean-examples";
          package = lean;
          files = [ (root + "/verify.ts") ];
          script = "node languages/lean/verify.ts ${lean} --pids ${toString pids}";
        };

        lean-tests = tests.check config rec {
          id = "lean";
          package = self.engines.lean pkgs { sources.Facts = root + "/fixtures/Facts.lean"; };
          task = args: config.remoteTask (args // { inherit package; });
        };

        lean-native = config.remoteTask {
          name = "lean-native";
          package = lean;
          files = [ (root + "/verify.ts") ];
          script = "node languages/lean/verify.ts ${lean} --native ${config.packages.lean-toolchain}/bin/lean";
        };
      };
    };
}
