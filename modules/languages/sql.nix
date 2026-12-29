# The SQL language package (languages/sql, the framework's docs/plan.md D42,
# amended by L22): SQLite, built to WebAssembly by SQLite's own build.
#
#   packages.sql           a package directory: manifest.json, the two workers,
#                          sqlite3.js and sqlite3.wasm with their licences, the
#                          grammar and the examples
#   packages.sql-wasm      sqlite3.js and sqlite3.wasm: SQLite's canonical
#                          ("vanilla") WebAssembly build, made by its own
#                          ext/wasm makefile from its source tree
#   packages.sql-workers   lsp.js and run.js bundled, and sqlite3.js minified
#   checks.sql-conformance the conformance kit: a diagnostic, hover and
#                          completion, every example, cancellation
#   checks.sql-libraries   a script and a database file of the site's own, in the
#                          run and the editor; one with a mistake stops the build
#
# `engines.sql pkgs { sources.shop = ./shop.sql; }' adds databases of the site's own
# (docs/plan.md L62): `ATTACH 'shop' AS shop' opens one, as SQLite opens a file,
# and each run gets a copy. A source is a script of SQL, which this SQLite runs
# when the package is built, or a database file; both workers load it as
# `libraries/<name>.db'. There are no `libraries': SQLite has no packages, and an
# extension of it is C, which would have to be in its build.
#
# Two workers (the framework's docs/protocol.md §3), both loading sqlite3.js
# with importScripts; it fetches sqlite3.wasm through the world's fetch:
#   lsp   diagnostics from SQLite's own parser, at the token
#         sqlite3_error_offset names; hover and completion from the schema
#         the script builds. Only the script's schema statements run, in a
#         scratch database; everything else is prepared, never stepped.
#   run   the `run` output (the script, in a fresh in-memory database, with
#         fresh copies of the site's own that it attaches; a table
#         for each statement that returns rows, a tree for an EXPLAIN QUERY
#         PLAN) and the `schema` output.
# The policy is `wasm`: sqlite3.js compiles WebAssembly and evaluates no JavaScript.
#
# The build is upstream's, as its ext/wasm/README.md and GNUmakefile give it:
# full-featured (FTS5, R-tree, percentile, dbstat, the bytecode and stmt
# virtual tables, sessions, math functions; integers as BigInt beyond 2^53),
# THREADSAFE=0, -Oz, wasm-strip and wasm-opt, as for SQLite's own
# downloads. The `omit-api` switch leaves out the APIs a playground cannot use:
# the OPFS and kvvfs VFSes (no storage outlives a run) and the Worker1
# message API (the workers call SQLite directly).
#
# One step stands in for configure's search for an Emscripten SDK, which
# nixpkgs' Emscripten is not laid out as: ext/wasm/config.make is made from
# its template, config.make.in, with the tools' paths. The workers' build
# minifies sqlite3.js (Vite's minifier, licence comments kept).
#
# Pinned: SQLite 3.55.0 (public domain), its source by hash. The unit tests
# run on the same version's npm distribution, `@sqlite.org/sqlite-wasm`
# (package-lock.json; the evaluation checks that the two agree). The grammar
# is the package's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/sql;

  version = "3.55.0";
  sqliteSource = {
    url = "https://sqlite.org/2026/sqlite-src-3550000.zip";
    hash = "sha256-JTKYszC7XHgDXbMzRhC3qtPwP5L2B5pmerItWOPJGo8=";
  };

  # The unit tests' SQLite (the npm distribution) is this one.
  npmVersion =
    (lib.importJSON ../../package-lock.json).packages."node_modules/@sqlite.org/sqlite-wasm".version;
  checkedVersion =
    assert lib.assertMsg (lib.hasPrefix "${version}-" npmVersion)
      "sql.nix builds SQLite ${version}, the unit tests use @sqlite.org/sqlite-wasm ${npmVersion}";
    version;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.table+json"
        "application/vnd.playground.tree+json"
      ];
      timeoutMs = 20000;
    }
    {
      id = "schema";
      title = "Schema";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.graph+json"
        "application/vnd.playground.tree+json"
        "application/vnd.playground.diagnostics+json"
      ];
    }
  ];

  examples = [
    {
      name = "The river that passes the most capitals";
      file = "capitals";
    }
    {
      name = "The strongest earthquakes";
      file = "quakes";
    }
    {
      name = "From Leonardo to Einstein in nine lives";
      file = "lives";
    }
    {
      name = "Search the cards of a museum";
      file = "museum";
    }
    {
      name = "How SQLite finds the next bus";
      file = "timetable";
    }
    {
      name = "Counting in the wrong place";
      file = "error";
      status = "error";
    }
  ];

  # `sources': scripts of SQL and database files by the name that ATTACH takes
  # (./_libraries.nix).
  mkPackage =
    pkgs:
    {
      sources ? { },
    }:
    let
      added = import ./_libraries.nix { inherit lib pkgs; } {
        language = "sql";
        libraries = [ ];
        inherit sources;
        scripts = map (f: root + "/${f}") [
          "analysis.ts"
          "databases.ts"
          "engine.ts"
          "libraries.ts"
          "script.ts"
          "text.ts"
        ];
        arguments = [ "${self.packages.${pkgs.stdenv.hostPlatform.system}.sql-wasm}" ];
        nodeModules = self.packages.${pkgs.stdenv.hostPlatform.system}.node-modules-workers;
      };
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) sql-wasm sql-workers;
      manifest = {
        name = "SQL";
        description = "SQLite in your browser, as WebAssembly: run a script and read each query's result as a table; diagnostics from SQLite's own parser, and hover and completion from the tables the script creates. It is SQLite's library: what the sqlite3 program adds, such as .tables or generate_series, is not here.";
        version = "SQLite ${checkedVersion}";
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
              {
                runtime = "wasm";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "sqlite3.js"
                  "sqlite3.wasm"
                ]
                ++ added.files [ ".db" ];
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
                  "sqlite3.js"
                  "sqlite3.wasm"
                ]
                ++ added.files [ ".db" ];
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
        # The package's own code; SQLite and its JavaScript API (public
        # domain, the blessing); Emscripten's runtime and musl (MIT).
        license = "(MIT OR Apache-2.0) AND blessing AND MIT AND SunPro";
      };
      src = pkgs.runCommand "playground-sql-files" { } ''
        mkdir -p $out/examples
        cp ${sql-workers}/{lsp.js,run.js,sqlite3.js} $out/
        cp ${sql-wasm}/{sqlite3.wasm,*.LICENSE} $out/
        cp ${root}/sql.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
        cp -r ${added.built}/. $out/
      '';
    in
    cp.mkLanguage pkgs {
      id = "sql";
      inherit src;
      source = manifest;
    }
    // {
      libraries = added.built;
    };
in
{
  flake.engines.sql = cp.mkEngine "sql" mkPackage;

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs { };
    in
    {
      toolchains.sqlite = {
        source = "https://github.com/sqlite/sqlite";
        languages = [ "sql" ];
        tag = "version-*";
      };

      packages = {
        sql-wasm = pkgs.stdenv.mkDerivation {
          pname = "sql-wasm";
          inherit version;
          src = pkgs.fetchurl sqliteSource;
          nativeBuildInputs = with pkgs; [
            emscripten
            tcl
            unzip
            which
          ];
          configurePhase = ''
            runHook preConfigure
            # Emscripten builds its C library into a cache on first use.
            export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
            ./configure --disable-tcl
            # What configure writes when it finds an SDK; a key the template
            # adds fails the build.
            substitute ext/wasm/config.make.in ext/wasm/config.make \
              --replace-fail @BIN_BASH@ ${pkgs.bash}/bin/bash \
              --replace-fail @EMCC_WRAPPER@ ${pkgs.emscripten}/bin/emcc \
              --replace-fail @BIN_WASM_STRIP@ ${pkgs.wabt}/bin/wasm-strip \
              --replace-fail @BIN_WASM_OPT@ ${pkgs.binaryen}/bin/wasm-opt
            if grep -n '@[A-Z_]*@' ext/wasm/config.make; then exit 1; fi
            runHook postConfigure
          '';
          buildPhase = ''
            runHook preBuild
            make sqlite3.c
            make -C ext/wasm -e emcc_opt=-Oz "omit-api=kvvfs OPFS worker1" \
              jswasm/sqlite3.js jswasm/sqlite3.wasm
            runHook postBuild
          '';
          installPhase = ''
            runHook preInstall
            mkdir -p $out
            cp ext/wasm/jswasm/sqlite3.{js,wasm} $out/
            cp LICENSE.md $out/sqlite.LICENSE
            cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
            runHook postInstall
          '';
        };

        sql-workers = config.npmTask {
          name = "sql-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            ../../languages/libraries.ts
          ];
          script = "node languages/sql/build.ts $TMPDIR/workers ${config.packages.sql-wasm}/sqlite3.js";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
        sql = package;
      };

      checks.sql-conformance = cp.checkLanguage pkgs package {
        diagnostic.text = "SELECT name FORM users;\n";
        invalid.text = "SELECT name FORM users;\n";
        definition = {
          text = "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL);\nSELECT name FROM users;\n";
          line = 1;
          character = 8;
          target = {
            line = 0;
            character = 44;
          };
        };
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
      checks.sql-libraries = import ./_libraries-check.nix { inherit config lib pkgs; } {
        language = "sql";
        package = self.engines.sql pkgs {
          sources = {
            shop = root + "/fixtures/shop.sql";
            # A database file, as SQLite's own shell writes one.
            stock = pkgs.runCommand "stock.db" { nativeBuildInputs = [ pkgs.sqlite ]; } ''
              sqlite3 $out < ${root}/fixtures/stock.sql
            '';
          };
        };
        program = ''
          ATTACH 'shop' AS shop;
          ATTACH DATABASE 'stock' AS stock;
          UPDATE stock.items SET pieces = pieces - 1 WHERE sku = 'tea';
          SELECT name, pieces FROM shop.products JOIN items USING (sku);
          SELECT NULL AS a, ''' AS b;
        '';
        # The hidden lines change a row too, and say nothing of it.
        hidden = 3;
        prints = "name\tpieces\nGreen tea\t11\nCoffee\t0\n2 rows\na\tb\nNULL\t\n1 row\n";
        hover = {
          "products JOIN" = "`name`: TEXT, not null";
          "pieces FROM" = "**column** `items.pieces`: INTEGER";
        };
        completion = {
          "FROM shop." = "products";
          "ATTACH DATABASE '" = "stock";
        };
        missing = {
          program = "ATTACH 'shpo' AS shop;\n";
          message = "no such database: shpo. This playground has shop, stock";
        };
        refused = [
          {
            package = self.engines.sql pkgs { sources.broken = root + "/fixtures/broken.sql"; };
            message = "broken: broken.sql:3: no such table: orders";
          }
        ];
      };
    };
}
