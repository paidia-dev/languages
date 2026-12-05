# The SQL language package (languages/sql, the framework's docs/plan.md D42): SQLite,
# built to WebAssembly by sql.js.
#
#   packages.sql           a package directory: manifest.json, the two workers,
#                          sql.js with its licence, the grammar and the examples
#   packages.sql-workers   lsp.js and run.js bundled, beside sql-wasm.js and
#                          sql-wasm.wasm, which are the npm package's browser
#                          build (no Node.js modules), copied from node_modules
#   checks.sql-conformance the conformance kit: a diagnostic, hover and
#                          completion, every example, cancellation
#   checks.sql-examples    the examples again, as the kit does not count them
#                          separately
#
# Two workers (the framework's docs/protocol.md §3), both loading sql-wasm.js with importScripts
# and sql-wasm.wasm as bytes through the world's fetch:
#   lsp   diagnostics from SQLite's own parser, hover and completion from the
#         schema the script builds. Only the script's schema statements run,
#         in a scratch database; everything else is prepared, never stepped.
#   run   the `run` output (the script, in a fresh in-memory database; a table
#         for each statement that returns rows) and the `schema` output.
# `config.json` carries the outputs the run worker declares. The policy is
# `wasm`: sql.js compiles WebAssembly and evaluates no JavaScript.
#
# Pinned: sql.js 1.16.0 (MIT) by package-lock.json's hash, SQLite 3.54.1
# (public domain). 1.17.0 is under 14 days old (.npmrc). The grammar is the
# package's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/sql;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.table+json"
      ];
      timeoutMs = 20000;
    }
    {
      id = "schema";
      title = "Schema";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.tree+json"
        "application/vnd.playground.diagnostics+json"
      ];
    }
  ];

  examples = [
    {
      name = "A join";
      file = "join";
    }
    {
      name = "An aggregate";
      file = "aggregate";
    }
    {
      name = "A recursive query and a window";
      file = "recursive";
    }
    {
      name = "A syntax error";
      file = "error";
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      sql-workers = self.packages.${pkgs.stdenv.hostPlatform.system}.sql-workers;
      source = {
        name = "SQL";
        description = "SQLite in your browser, as WebAssembly: run a script and read each query's result as a table; diagnostics from SQLite's own parser, and hover and completion from the tables the script creates.";
        version = "3.54.1";
        aliases = [ "sqlite" ];
        extensions = [ ".sql" ];
        inherit outputs;
        grammar = {
          scopeName = "source.sql";
          path = "sql.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "--";
            block = [
              "/*"
              "*/"
            ];
          };
          brackets = [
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
                  "sql-wasm.js"
                  "sql-wasm.wasm"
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
                  "sql-wasm.js"
                  "sql-wasm.wasm"
                  "config.json"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.sql";
            expected = "examples/${e.file}.expected";
          }
          // lib.optionalAttrs (e ? status) { inherit (e) status; }
        ) examples;
        # The package's own code, sql.js (MIT), SQLite (public domain).
        license = "(MIT OR Apache-2.0) AND MIT AND blessing";
      };
      src = pkgs.runCommand "playground-sql-files" { } ''
        mkdir -p $out/examples
        cp ${sql-workers}/{lsp.js,run.js,sql-wasm.js,sql-wasm.wasm,sql.js.LICENSE} $out/
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit outputs; })} $out/config.json
        cp ${root}/sql.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "sql";
      inherit src source;
    };
in
{
  flake.engines.sql = cp.mkEngine "sql" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
    in
    {
      packages = {
        sql-workers = config.npmTask {
          name = "sql-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
          ];
          script = "node languages/sql/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
        sql = package;
      };

      checks.sql-conformance = cp.checkLanguage pkgs package {
        diagnostic.text = "SELECT name FORM users;\n";
        invalid.text = "SELECT name FORM users;\n";
        hover = {
          text = "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL);\nSELECT name FROM users;\n";
          line = 1;
          character = 8;
          contains = "TEXT";
        };
        completion = {
          text = "SEL";
          line = 0;
          character = 3;
          label = "SELECT";
        };
      };
      checks.sql-examples = cp.checkLanguage pkgs package { };
    };
}
