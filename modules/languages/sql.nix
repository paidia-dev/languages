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
#   checks.sql-examples    the examples again, as the kit does not count them
#                          separately
#
# Two workers (the framework's docs/protocol.md §3), both loading sqlite3.js
# with importScripts; it fetches sqlite3.wasm through the world's fetch:
#   lsp   diagnostics from SQLite's own parser, at the token
#         sqlite3_error_offset names; hover and completion from the schema
#         the script builds. Only the script's schema statements run, in a
#         scratch database; everything else is prepared, never stepped.
#   run   the `run` output (the script, in a fresh in-memory database; a table
#         for each statement that returns rows) and the `schema` output.
# `config.json` carries the outputs the run worker declares. The policy is
# `wasm`: sqlite3.js compiles WebAssembly and evaluates no JavaScript.
#
# The build is upstream's, as its ext/wasm/README.md and GNUmakefile give it:
# full-featured (FTS5, R-tree, percentile, dbstat, the bytecode and stmt
# virtual tables, sessions, math functions; integers as BigInt beyond 2^53),
# THREADSAFE=0, -Oz and wasm-strip, as for SQLite's own downloads. Its
# optional wasm-opt pass is off: with nixpkgs' binaryen 133, the pass's
# --all-features gives a module Node.js 24 does not compile ("unknown import
# kind"). The `omit-api` switch leaves out the APIs a playground cannot use:
# the OPFS and kvvfs VFSes (no storage outlives a run) and the Worker1
# message API (the workers call SQLite directly).
#
# Two steps stand in for configure's search for an Emscripten SDK, which
# nixpkgs' Emscripten is not laid out as: ext/wasm/config.make is made from
# its template, config.make.in, with the tools' paths; c-pp, the build's own
# preprocessor, gets libm, which its link line lacks. The workers' build
# minifies sqlite3.js (Vite's minifier, licence comments kept).
#
# Pinned: SQLite 3.54.1 (public domain), its source by hash. The unit tests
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

  version = "3.54.1";
  sqliteSource = {
    url = "https://sqlite.org/2026/sqlite-src-3540100.zip";
    hash = "sha256-OH5/bK1Hl7F4SMB9RT3GYGkXuzVqbP5aOrr9OMJAxxs=";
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
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) sql-wasm sql-workers;
      manifest = {
        name = "SQL";
        description = "SQLite in your browser, as WebAssembly: run a script and read each query's result as a table; diagnostics from SQLite's own parser, and hover and completion from the tables the script creates.";
        version = checkedVersion;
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
                  "sqlite3.js"
                  "sqlite3.wasm"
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
                  "sqlite3.js"
                  "sqlite3.wasm"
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
        # The package's own code; SQLite and its JavaScript API (public
        # domain, the blessing); Emscripten's runtime and musl (MIT).
        license = "(MIT OR Apache-2.0) AND blessing AND MIT";
      };
      src = pkgs.runCommand "playground-sql-files" { } ''
        mkdir -p $out/examples
        cp ${sql-workers}/{lsp.js,run.js,sqlite3.js} $out/
        cp ${sql-wasm}/{sqlite3.wasm,*.LICENSE} $out/
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit outputs; })} $out/config.json
        cp ${root}/sql.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "sql";
      inherit src;
      source = manifest;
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
          # c-pp is built at -O0, where _FORTIFY_SOURCE only warns.
          hardeningDisable = [ "fortify" ];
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
              --replace-fail @BIN_WASM_OPT@ ""
            if grep -n '@[A-Z_]*@' ext/wasm/config.make; then exit 1; fi
            runHook postConfigure
          '';
          buildPhase = ''
            runHook preBuild
            make sqlite3.c
            make -C ext/wasm c-pp CC="cc -Wl,--no-as-needed -lm"
            make -C ext/wasm -e emcc_opt=-Oz "omit-api=kvvfs OPFS worker1" \
              jswasm/sqlite3.js jswasm/sqlite3.wasm
            runHook postBuild
          '';
          installPhase = ''
            runHook preInstall
            mkdir -p $out
            cp ext/wasm/jswasm/sqlite3.{js,wasm} $out/
            cp LICENSE.md $out/sqlite.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/system/lib/libc/musl/COPYRIGHT $out/musl.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
            runHook postInstall
          '';
        };

        sql-workers = config.npmTask {
          name = "sql-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
          ];
          script = "node languages/sql/build.ts $TMPDIR/workers ${config.packages.sql-wasm}/sqlite3.js";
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
