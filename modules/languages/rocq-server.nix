# Rocq on a remote the site operates (languages/rocq-server, decision L46 in docs/plan.md):
#
#   packages.rocq-server            the package directory: manifest.json, the grammar with its
#                                   licence, and the examples. Its one worker runs on a remote
#                                   (the framework's D71, D99), never in the browser.
#                                   `engines.rocq-server pkgs { }'.
#   packages.rocq-server-remote     remote.js, the worker for the remote, bundled, with the
#                                   licences of what the jail holds
#   packages.rocq-server-runtime    what the jail holds beside it: rocq-lsp, the Standard Library
#                                   and MathComp (_rocq/server.nix)
#   checks.rocq-server-conformance  the conformance kit through a loopback remote
#                                   (unsafe-process): a diagnostic, hover, completion, every
#                                   example, cancellation, stepping
#   checks.rocq-server-examples     the browser package's own check on this one
#                                   (languages/rocq/verify.ts), and each example's messages
#                                   equal those of `rocq compile'
#
# The newest Rocq with MathComp, which the browser package (rocq.nix: Rocq 9.1 and the Standard
# Library, as coq-lsp's WebAssembly build has them) does not have. It is a package of its own, not
# a variant or a remote of `rocq': a manifest names its engine on a remote by the hash of its
# build, so a site with no server would have to build this one to serve the browser's, and the two
# are different versions of Rocq. A site without a server serves `rocq' as before; one with a
# server chooses, and may give this one the id `rocq' (docs/plan.md L46).
#
# The worker is rocq-lsp (`coq-lsp') behind the browser package's adapter
# (languages/rocq/adapter.ts), started by languages/rocq-server/remote.ts: the same goals with
# their tags and names, steps, what is still checked, and a name's detail. One worker serves `lsp'
# and `outputs': the server holds the checked documents.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/rocq-server;
  shared = import ./_rocq/source.nix { inherit lib; };

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) rocq-server-remote;
      remote = import ./_remote.nix { inherit pkgs; };
      server = import ./_rocq/server.nix { inherit pkgs; };
      own = lib.importJSON (root + "/source.json");
      source =
        lib.throwIfNot
          (lib.all (v: lib.hasInfix v own.description) [
            server.version
            server.mathcomp.version
          ])
          "languages/rocq-server/source.json: the description names Rocq ${server.version} and MathComp ${server.mathcomp.version}"
          (
            shared
            // own
            // {
              inherit (server) version;
              examples = own.examples ++ shared.examples;
              # An answer waits for the libraries its document requires, and all of MathComp takes
              # long on a busy machine. languages/rocq-server/remote.ts declares the same.
              outputs = map (output: output // { timeoutMs = 120000; }) shared.outputs;
            }
          );
      src = pkgs.runCommand "playground-rocq-server-files" { } ''
        mkdir -p $out/examples
        cp ${server.src}/editor/code/syntaxes/coq.json $out/rocq.tmLanguage.json
        cp ${server.src}/editor/code/License-vscoq.text $out/rocq.tmLanguage.LICENSE.txt
        cp ${../../languages/rocq/examples}/* ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "rocq-server";
      inherit src source;
      remote.rocq = {
        command = [
          "${remote.nodejs}/bin/node"
          "${rocq-server-remote}/remote.js"
          "${server.runtime}/bin/coq-lsp"
        ];
        closure = [
          rocq-server-remote
          server.runtime
        ];
        inherit (server) env;
        limits = {
          memoryMiB = 3072;
          cpuSeconds = 1200;
          # One sentence may compute without a word for as long as its output may take.
          busyMs = 130000;
        };
        startMs = 10000;
      };
    };
in
{
  flake.engines.rocq-server = cp.mkEngine "rocq-server" (pkgs: { }: mkPackage pkgs);

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      rocq-server = mkPackage pkgs;
      server = import ./_rocq/server.nix { inherit pkgs; };
      remote = import ./_remote.nix { inherit pkgs; };
      sources = lib.fileset.unions (
        map (dir: lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) dir) [
          root
          ../../languages/rocq
          ../../languages/_remote
        ]
        ++ [ ../../languages/rocq/outputs.json ]
      );

      # What the jail holds beside Node: Rocq with its libraries, ncurses, which Elpi links, and
      # bash, which comes with npm in the framework's own Node.
      notices = {
        parts = server.parts ++ [ pkgs.ncurses ];
        named = [
          {
            part = pkgs.bashNonInteractive;
            ids = [ "GPL-3.0-or-later" ];
          }
        ];
      };
    in
    {
      # No page of a site here (its host runs no server); a browser spec, through a remote.
      remotePackages = [ rocq-server ];

      packages = {
        inherit rocq-server;
        rocq-server-runtime = server.runtime;

        rocq-server-remote = config.npmTask {
          name = "rocq-server-remote";
          files = [ sources ];
          script = "node languages/_remote/build.ts languages/rocq-server/remote.ts $TMPDIR/worker";
          installPhase = ''
            cp -r $TMPDIR/worker $out
            cp -r ${remote.notices "rocq-server" notices} $out/licenses
          '';
        };
      };

      checks = {
        rocq-server-conformance = cp.checkLanguageRemote pkgs rocq-server {
          diagnostic.text = "Definition x : nat := true.\n";
          hover = {
            text = "Definition x : nat := 0.\nCheck x.\n";
            line = 1;
            character = 6;
            contains = "nat";
          };
          completion = {
            text = "Definition x := 1.\nCheck x.\n";
            line = 1;
            character = 7;
            label = "x";
          };
          patienceMs = 120000;
        };

        rocq-server-examples = config.remoteTask {
          name = "rocq-server-examples";
          package = rocq-server;
          files = [ sources ];
          script = ''
            export ROCQPATH=${server.env.ROCQPATH} OCAMLPATH=${server.env.OCAMLPATH}
            node languages/rocq/verify.ts ${rocq-server} --remote --native ${server.rocq}/bin/rocq
          '';
        };
      };
    };
}
