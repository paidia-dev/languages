# The DBML package (languages/dbml, docs/plan.md L112): the schema of a database, read by DBML's own
# compiler, drawn by Graphviz and written as SQL by DBML's exporters.
#
#   packages.dbml            the package directory: manifest.json, the worker, the grammar, the examples
#                            and the licences
#   packages.dbml-worker     server.js, the worker with DBML and Graphviz in it
#   checks.dbml-conformance  the conformance kit: errors, hover, completion, every example
#   checks.dbml-behaviour    messages and fixes, the drawing's lines, the places of its tables, the SQL of
#                            each database (languages/dbml/behaviour.check.ts)
#
# `@dbml/parse' is the compiler with its services for an editor, `@dbml/core' has the exporters. Both have
# one version, so move them together: change the version and both hashes. build.ts puts empty classes in place of
# the parsers of SQL in `@dbml/core', 15 MB, and fails if it finds none. Graphviz is in _graphviz.nix.
#
# Licences: DBML is Apache-2.0. Its files bundle Lodash, Luxon and a class of Visual Studio Code's editor, all
# MIT. The grammar is this repository's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/dbml;

  graphviz = import ./_graphviz.nix;
  release = "13.1.1";
  version = "DBML ${release}";

  tarballs =
    pkgs:
    import ./_npm-tarballs.nix { inherit lib pkgs; } "dbml" (
      graphviz.npm
      // {
        "@dbml/core" = {
          version = release;
          hash = "sha512-fSOQOdbX+obgvx1yZ1UidX3ESfhHnYmqU8l2PbGmcuQrlni+UurIcyWVeM6/XcwOazI8pCY6wom00HPEmKIlrg==";
        };
        "@dbml/parse" = {
          version = release;
          hash = "sha512-2ANbK7tZwnccKqkm16msYGoVVQpjxeURBEUy09YoUgLa15oym8DFvAUHth6d+/FgP5S1EQOopUxR4UyfvjxqnA==";
        };
      }
    );

  # The licences of what DBML's files bundle, which its packages do not have.
  bundled = pkgs: {
    lodash = pkgs.fetchurl {
      url = "https://raw.githubusercontent.com/lodash/lodash/4.18.1/LICENSE";
      hash = "sha256-9x6O0Sa0Y0ZJSq1UhodM2PCq/pUJLtZ9Ljy2EQ+Tmrw=";
    };
    luxon = pkgs.fetchurl {
      url = "https://raw.githubusercontent.com/moment/luxon/3.7.2/LICENSE.md";
      hash = "sha256-bLLyv2l+6cb6nrjyJ8Y+5uejy6QtRxfxTHRe+bbLwAY=";
    };
    vscode = pkgs.fetchurl {
      url = "https://raw.githubusercontent.com/microsoft/vscode/1.83.1/LICENSE.txt";
      hash = "sha256-lIAnExeSUmXoBqmhlqqjNBCpYvqdTR4kikpRh7yMnfk=";
    };
  };

  outputs = [
    {
      id = "schema";
      title = "Schema";
      triggers = [
        "run"
        "change"
        "demand"
      ];
      kinds = [
        "image/svg+xml"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 10000;
    }
    {
      id = "sql";
      title = "SQL";
      triggers = [
        "run"
        "change"
        "demand"
      ];
      kinds = [
        "application/vnd.playground.code+json"
        "application/vnd.playground.diagnostics+json"
      ];
      options = [
        {
          id = "database";
          title = "Database";
          values = [
            {
              id = "postgresql";
              title = "PostgreSQL";
            }
            {
              id = "mysql";
              title = "MySQL";
            }
            {
              id = "mssql";
              title = "SQL Server";
            }
            {
              id = "oracle";
              title = "Oracle";
            }
          ];
        }
      ];
      timeoutMs = 10000;
    }
  ];

  examples = [
    {
      name = "An airline";
      file = "flights";
    }
    {
      name = "Languages and where they are spoken";
      file = "languages";
    }
    {
      name = "A hospital, with columns that tables share";
      file = "hospital";
    }
    {
      name = "Volcanoes and their eruptions, with rows";
      file = "volcanoes";
      also = "sql";
    }
    {
      name = "Three mistakes";
      file = "mistakes";
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      worker = self.packages.${pkgs.stdenv.hostPlatform.system}.dbml-worker;
      libraries = (tarballs pkgs).directory;
      source = {
        name = "DBML";
        description = "The tables of a database in DBML, read by DBML's own compiler in your browser: a diagram of the tables, drawn by Graphviz as you type, and the SQL that creates them in PostgreSQL, MySQL, SQL Server or Oracle. Errors are underlined, names and types are completed, and each table in the diagram leads to its places in the text. No database runs, and there is no SQL for SQLite.";
        inherit version outputs;
        extensions = [ ".dbml" ];
        grammar = {
          scopeName = "source.dbml";
          path = "dbml.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "//";
            block = [
              "/*"
              "*/"
            ];
          };
          indentUnit = "  ";
        };
        workers = [
          {
            id = "server";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "wasm";
                entry = "server.js";
                files = [ "server.js" ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          {
            file,
            also ? null,
            ...
          }@example:
          removeAttrs example [
            "file"
            "also"
          ]
          // {
            path = "examples/${file}.dbml";
            expected = lib.genAttrs ([ "schema" ] ++ lib.optional (also != null) also) (
              output: "examples/${file}.${output}"
            );
          }
        ) examples;
        license = "(MIT OR Apache-2.0) AND ${graphviz.licence}";
      };
      sourceFile = (import ./_source.nix { inherit pkgs; }).file {
        module = "modules/languages/dbml.nix";
        parts = [ graphviz.source ];
      };
      src = pkgs.runCommand "playground-dbml-files" { } ''
        mkdir $out
        cp ${worker}/server.js ${root}/dbml.tmLanguage.json ${graphviz.notices { inherit pkgs; }}/* $out/
        cp -r ${root}/examples $out/
        cp ${libraries}/@dbml/core/LICENSE $out/dbml.LICENSE.txt
        ${lib.concatStrings (
          lib.mapAttrsToList (name: text: "cp ${text} $out/${name}.LICENSE.txt\n") (bundled pkgs)
        )}
        cp ${sourceFile} $out/dbml.SOURCE.txt
      '';
    in
    cp.mkLanguage pkgs {
      id = "dbml";
      inherit src source;
    };
in
{
  flake.engines.dbml = cp.mkEngine "dbml" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
    in
    {
      inherit (tarballs pkgs) toolchains;

      packages = {
        dbml = package;
        dbml-worker = config.npmTask {
          name = "dbml-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            ../../languages/areas.ts
            ../../languages/described.ts
            ../../languages/dot/graphviz.ts
            ../../languages/show.ts
          ];
          # A copy, so that the comments in the bundle name a path of the build, not of the store.
          script = ''
            cp -r --no-preserve=mode ${(tarballs pkgs).directory} libraries
            node languages/dbml/build.ts "${version}" $PWD/libraries $TMPDIR/worker
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        dbml-conformance = cp.checkLanguage pkgs package {
          invalid.text = "Table a {";
          diagnostic.text = "Table a { id int [ref: > b.id] }";
          hover = {
            text = "Table a { id int }\nTable b { a int [not null, ref: ?> a.id] }";
            line = 1;
            character = 38;
            contains = "id int";
          };
          completion = {
            text = "Table a { id int [] }";
            line = 0;
            character = 18;
            label = "primary key";
          };
        };
        dbml-behaviour = config.npmTask {
          name = "dbml-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/dbml/behaviour.check.ts ${package}";
        };
      };
    };
}
