# The Lean 4 language package (languages/lean, decision L23 in docs/plan.md):
#
#   packages.lean              the package directory: manifest.json, Shiki's Lean grammar with
#                              its licence, and the examples. Its one worker runs on a remote the
#                              site operates (the framework's D71, D99): no browser variant yet.
#                              `passthru.native` is the worker's entry (command, closure, limits),
#                              which `lib.mkRemoteEngines` and `paidia engines --native` take.
#                              `engines.lean pkgs { }`.
#   packages.lean-toolchain    Lean 4.37.1 built from source (_lean/toolchain.nix)
#   packages.lean-workspace    the Lake workspace the server runs in (_lean/workspace.nix)
#   packages.lean-i686         Lean built for i686, its library as 32-bit .olean files, and
#   packages.lean-wasm         Lean's Emscripten build (-pthread) on it: the toolchain of the
#                              browser variants, not a variant yet (_lean/wasm.nix); on
#                              x86_64-linux only
#   packages.lean-remote       remote.js, the worker for the remote, bundled, with the licences of
#                              what the jail holds
#   checks.lean-conformance    the conformance kit through a loopback remote (unsafe-process):
#                              a diagnostic, hover, completion, every example, cancellation
#   checks.lean-examples       what the kit does not ask: every example twice, the goals with
#                              tags, a tag's detail, what Lean still checks, input and arguments
#                              (languages/lean/verify.ts, through a loopback remote too)
#   checks.lean-native         the oracle: each example's messages from `lean --json`, and
#                              `main`'s output from `lean --run`, equal the package's
#
# The worker is Lean's own server, started as Lean's editors start it: `lake serve` in a
# read-only Lake workspace (its watchdog and a file worker per document), behind an adapter
# (languages/lean/adapter.ts) that speaks the package protocol: LSP passes through,
# `$/lean/fileProgress` is what is still checked, the goals come from Lean's RPC with each
# subexpression a tag, in one RPC session per document. One worker serves `lsp` and
# `outputs`: the server holds the environment. The adapter imports nothing of Node, so a
# browser build of Lean (the framework's threaded variants) will serve it unchanged; only
# remote.ts, the transport, is Node's.
#
# The libraries are Lean's own: Init, Std and Lean. Batteries and Mathlib are an engine option
# for later (docs/plan.md L23 measures them).
#
# Why on a remote: every browser build of Lean needs threads (SharedArrayBuffer), and Lean's
# server spawns a process per document (the framework's D21). The jail's limits: 2 GiB of
# memory (Init and Std are mapped from the store: ~640 MB), 1200 CPU seconds, `LEAN_NUM_THREADS`
# 2 so that a session stays below the jail's 128 processes and threads (about 11 a document).
# `TZ` names a zone file: the server's log stamps local time, and a jail has no /etc/localtime.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/lean;
  outputs = lib.importJSON (root + "/outputs.json");
  source = lib.importJSON (root + "/source.json") // {
    inherit outputs;
  };

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) lean-remote;
      remote = import ./_remote.nix { inherit pkgs; };
      toolchain = (import ./_lean/toolchain.nix { inherit pkgs; }).lean;
      workspace = import ./_lean/workspace.nix { inherit pkgs toolchain; };
      src = pkgs.runCommand "playground-lean-files" { } ''
        mkdir -p $out/examples
        cp ${root}/lean.tmLanguage.json ${root}/lean.tmLanguage.LICENSE.md $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "lean";
      inherit src source;
      remote.lean = {
        # `lake serve` in the workspace, as Lean's editors start the server.
        command = [
          "${remote.nodejs}/bin/node"
          "${lean-remote}/remote.js"
          "${workspace}"
          "${toolchain}/bin/lake"
          "serve"
        ];
        closure = [
          lean-remote
          toolchain
          workspace
          pkgs.tzdata
        ];
        env = {
          LEAN_NUM_THREADS = "2";
          # The server's log stamps local time; a jail has no /etc/localtime.
          TZ = ":${pkgs.tzdata}/share/zoneinfo/UTC";
        };
        limits = {
          memoryMiB = 2048;
          cpuSeconds = 1200;
        };
        # Lean's server and Init's import: about a second here; a cold page cache takes longer.
        startMs = 10000;
      };
    };
in
{
  flake.engines.lean = cp.mkEngine "lean" (pkgs: { }: mkPackage pkgs);

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      lean = mkPackage pkgs;
      toolchain = (import ./_lean/toolchain.nix { inherit pkgs; }).lean;
      wasm = import ./_lean/wasm.nix { inherit pkgs; };
      remote = import ./_remote.nix { inherit pkgs; };

      # What the jail holds beside Node: Lean, and the C compiler that `lake' names.
      notices = {
        parts = [
          toolchain
          (import ./_lean/toolchain.nix { inherit pkgs; }).cadical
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
              pkgs.stdenv.cc.bintools.bintools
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
            ../../languages/_remote/child.ts
            ../../languages/_remote/messages.ts
            ../../languages/_remote/build.ts
            (root + "/outputs.json")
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
        };

        lean-examples = config.remoteTask {
          name = "lean-examples";
          package = lean;
          files = [ (root + "/verify.ts") ];
          script = "node languages/lean/verify.ts ${lean}";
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
