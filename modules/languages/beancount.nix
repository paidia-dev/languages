# The Beancount language package (languages/beancount, docs/plan.md L114): plain-text accounting, by
# rustledger, an implementation of Beancount in Rust, whose own build for the web the package bundles:
#
#   packages.beancount             the package directory: manifest.json, the worker, rustledger's module, the
#                                  grammar and the examples, with the licences
#   packages.beancount-worker      worker.js, with rustledger's bindings in it
#   packages.beancount-notices     the licences of the crates in the module
#   checks.beancount-conformance   the conformance kit: an error, hover, completion, every example
#   checks.beancount-behaviour     the places of the errors, the account at the cursor, a page's own query,
#                                  completion in a query, Format, the entries that a bar of the expenses marks
#                                  (languages/beancount/behaviour.check.ts)
#
# One worker answers the editor and the outputs: it reads a ledger once for both, and nothing in it can run
# without an end. `journal' has three triggers: Run, an edit, and the cursor. A run has no cursor in a page
# whose results are made at its build, so there it shows every entry.
#
# The module comes from npm's registry, unmodified (_npm-tarballs.nix). The source of its release only names its
# crates (_crates/released.nix). A new version takes the three hashes, and the Rust of its rust-toolchain.toml.
#
# Licences: rustledger is GPL-3.0-only, its crates are permissive or MPL-2.0. The grammar is the package's own.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/beancount;
  version = "0.25.0";

  libraries =
    pkgs:
    import ./_npm-tarballs.nix { inherit lib pkgs; } "beancount" {
      "@rustledger/wasm" = {
        inherit version;
        hash = "sha512-EpkFj7sVtw6Nko8bZrK0Qg61Li7sTDUJtnfAKQseI7vD63yvrRX0d2c2t+CoDLPSQ887H5fbB/8Wwru0+C7lCQ==";
      };
    };
  archive = "https://github.com/rustledger/rustledger/archive/refs/tags/v${version}.tar.gz";

  table = "application/vnd.playground.table+json";
  diagnostics = "application/vnd.playground.diagnostics+json";
  outputs = [
    {
      id = "balances";
      title = "Balances";
      triggers = [
        "run"
        "change"
      ];
      kinds = [
        table
        diagnostics
      ];
    }
    {
      id = "expenses";
      title = "Expenses";
      triggers = [
        "run"
        "change"
      ];
      kinds = [
        "image/svg+xml"
        "text/plain"
        diagnostics
      ];
    }
    {
      id = "journal";
      title = "Journal";
      triggers = [
        "run"
        "change"
        "demand"
      ];
      needs = "position";
      follow = "cursor";
      kinds = [
        table
        "text/plain"
        diagnostics
      ];
    }
    {
      id = "query";
      title = "Query";
      triggers = [
        "run"
        "change"
      ];
      kinds = [
        table
        "text/plain"
        diagnostics
      ];
      params = [
        {
          id = "query";
          title = "Query";
          type = "string";
          default = "";
        }
      ];
    }
  ];

  example =
    {
      name,
      file,
      status ? null,
    }:
    {
      inherit name;
      path = "examples/${file}.beancount";
      expected = lib.genAttrs (map (output: output.id) outputs) (output: "examples/${file}.${output}");
    }
    // lib.optionalAttrs (status != null) { inherit status; };

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) beancount-notices beancount-worker;
      rustledger = "${(libraries pkgs).directory}/@rustledger/wasm";
    in
    cp.mkLanguage pkgs {
      id = "beancount";
      src = pkgs.runCommand "playground-beancount-files" { } ''
        mkdir -p $out/examples
        cp ${beancount-worker}/worker.js ${root}/beancount.tmLanguage.json $out/
        cp ${rustledger}/rustledger_wasm_bg.wasm $out/
        cp ${rustledger}/LICENSE $out/rustledger.LICENSE
        cp ${beancount-notices}/* $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/beancount.nix";
            parts = [
              {
                name = "rustledger ${version}";
                licence = "GPL-3.0-only";
                url = archive;
              }
            ];
            crates = beancount-notices;
          }
        } $out/beancount.SOURCE.txt
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "Beancount";
        description = "Plain-text accounting in the format of Beancount, by rustledger ${version}: each entry is checked as you type, with the balances of the accounts, the expenses as bars, the journal of the account at the cursor, and queries in BQL. One file: no plugin in Python, and no import from a bank.";
        aliases = [ "bean" ];
        extensions = [
          ".beancount"
          ".bean"
        ];
        version = "rustledger ${version}";
        grammar = {
          scopeName = "source.beancount";
          path = "beancount.tmLanguage.json";
        };
        editor = {
          comments.line = ";";
          indentUnit = "  ";
          # A number or a date is one word; an account is not, since it is completed part by part.
          wordChars = "-.";
        };
        workers = [
          {
            id = "beancount";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "wasm";
                entry = "worker.js";
                files = [
                  "worker.js"
                  "rustledger_wasm_bg.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        inherit outputs;
        examples = map example [
          {
            name = "Three friends, one weekend: who owes whom";
            file = "hut";
          }
          {
            name = "A month of money";
            file = "month";
          }
          {
            name = "Questions to a ledger";
            file = "questions";
          }
          {
            name = "Two currencies";
            file = "trip";
          }
          {
            name = "Shares, bought and sold";
            file = "shares";
          }
          {
            name = "Three mistakes";
            file = "mistakes";
            status = "error";
          }
        ];
        # The package's own code; rustledger (GPL-3.0-only); its crates, two of them MPL-2.0; Rust's library.
        license = "(MIT OR Apache-2.0) AND GPL-3.0-only AND MPL-2.0 AND MIT AND Apache-2.0 AND Zlib AND Unicode-3.0 AND SunPro AND Apache-2.0 WITH LLVM-exception";
      };
    };
in
{
  flake.engines.beancount = cp.mkEngine "beancount" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      beancount = mkPackage pkgs;

      toolchain = (inputs.rust-overlay.lib.mkRustBin { } pkgs).stable."1.100.0".minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
      };
    in
    {
      inherit (libraries pkgs) toolchains;

      packages = {
        inherit beancount;

        beancount-notices = import ./_crates/released.nix { inherit pkgs; } {
          name = "beancount";
          inherit toolchain version;
          package = "rustledger-wasm";
          source = archive;
          owner = "rustledger";
          repo = "rustledger";
          hash = "sha256-tZQr+S/bC5uwW2V6gx7OAkjysZuyMST2JzhcW6+05NI=";
          cargoHash = "sha256-A1zHb/aoGzT3yx8qEi9/ajTi/q8jbCpk7SC0Mtf2KtU=";
          # Cargo's list joins what all programs of the source ask of a crate; the module has no Wasmtime.
          changes.postPatch = "sed -i 's/^default = .*/default = []/' crates/rustledger{,-plugin}/Cargo.toml";
        };

        beancount-worker = config.npmTask {
          name = "beancount-worker";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/areas.ts
            ../../languages/chart.ts
            ../../languages/columns.ts
            ../../languages/described.ts
            ../../languages/show.ts
          ];
          script = ''
            cp -r ${(libraries pkgs).directory} languages/beancount/node_modules
            node languages/beancount/build.ts $TMPDIR/worker
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        beancount-conformance = cp.checkLanguage pkgs beancount {
          invalid.text = "2026-01-01 open assets\n";
          diagnostic.text = "2026-01-01 open assets\n";
          hover = {
            text = "2026-01-01 open Assets:Bank EUR\n";
            line = 0;
            character = 20;
            contains = "Assets:Bank";
          };
          completion = {
            text = "2026-01-01 open Assets:Bank EUR\n2026-01-02 close As";
            line = 1;
            character = 19;
            label = "Assets:Bank";
          };
          wordCompletion = {
            text = "2026-01-01 open Assets:Bank-Two EUR\n2026-01-02 close Assets:Bank-T";
            line = 1;
            character = 31;
            label = "Bank-Two";
          };
        };
        beancount-behaviour = config.npmTask {
          name = "beancount-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/beancount/behaviour.check.ts ${beancount}";
        };
      };
    };
}
