# The SPARQL language package (languages/sparql, docs/plan.md L108): queries over a small graph in Turtle,
# answered by Oxigraph and written with the language server qlue-ls, both WebAssembly from npm:
#
#   packages.sparql            the package directory: manifest.json, the two workers, the two modules, the
#                              grammar and the examples, with their licences
#   packages.sparql-workers    lsp.js and run.js
#   packages.sparql-grammar    Shiki's grammar of SPARQL, with that of Turtle in it. Both are Stardog's,
#                              whose licence is beside them and not in the notices that Shiki's have
#   packages.oxigraph-notices, .qlue-ls-notices
#                              the licences of the crates in each module
#   checks.sparql-conformance  the conformance kit: errors, hover, completion, every example
#   checks.sparql-behaviour    names of the data in the editor, the page's files, updates, blank nodes, the
#                              words of errors, and tests that fail (languages/sparql/behaviour.check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   qlue-ls. It asks an endpoint for the names in the data: Oxigraph beside it answers, over the page's
#         files, so nothing goes over the network.
#   run   Oxigraph alone, as a query can take long.
#
# Both libraries come from npm's registry (_npm-tarballs.nix). What each module links is read from the source of
# the same release.
#
# Licences: Oxigraph is MIT OR Apache-2.0, qlue-ls MIT, the grammars Apache-2.0, the crates MIT, Apache-2.0,
# Unicode-3.0, Zlib, ISC and SunPro (the two THIRD-PARTY-NOTICES.txt name each).
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/sparql;
  oxigraphVersion = "0.5.14";
  qlueVersion = "3.14.0";

  tests = import ./_tests.nix;

  libraries =
    pkgs:
    import ./_npm-tarballs.nix { inherit lib pkgs; } "sparql" {
      oxigraph = {
        version = oxigraphVersion;
        hash = "sha512-otQI5vZ1yyK3NkDOGFjiQFdetclL13NIWkdXe0iWHoQBjk/BfyYmdfLJlZc1DbVEBwi5D6k310hUhJVFS1pzMg==";
      };
      qlue-ls = {
        version = qlueVersion;
        hash = "sha512-BgSb02Rriah9STvgtcFybGkAz+Ftd5WrhYrYPjt+93Bk9Gp8NCMplNcqFgiqrr8jdngfiSk9vuhyvmpBzxirRw==";
      };
    };

  diagnostics = "application/vnd.playground.diagnostics+json";
  graph = [
    "application/vnd.playground.graph+json"
    "application/vnd.playground.code+json"
    "text/plain"
  ];

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system})
        oxigraph-notices
        qlue-ls-notices
        sparql-grammar
        sparql-workers
        ;
      npm = (libraries pkgs).directory;
    in
    cp.mkLanguage pkgs {
      id = "sparql";
      src = pkgs.runCommand "playground-sparql-files" { } ''
        mkdir -p $out/examples
        cp ${sparql-workers}/* ${sparql-grammar}/* ${oxigraph-notices}/* ${qlue-ls-notices}/* $out/
        cp ${npm}/oxigraph/web_bg.wasm $out/oxigraph.wasm
        cp ${npm}/qlue-ls/qlue_ls_bg.wasm $out/qlue-ls.wasm
        cp ${npm}/qlue-ls/LICENSE $out/qlue-ls.LICENSE.txt
        cp ${oxigraph-notices.src}/LICENSE-MIT $out/oxigraph.LICENSE-MIT.txt
        cp ${oxigraph-notices.src}/LICENSE-APACHE $out/oxigraph.LICENSE-APACHE.txt
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "SPARQL";
        description = "SPARQL queries over a small graph of your own in Turtle, or over a built-in one, answered in your browser by Oxigraph: a table, a yes or no, or a new graph. The editor is the language server qlue-ls, which knows the names in the data. No endpoint on the network can be asked.";
        aliases = [ "rq" ];
        extensions = [
          ".rq"
          ".ru"
        ];
        version = "Oxigraph ${oxigraphVersion}";
        readsFiles = true;
        grammar = {
          scopeName = "source.sparql";
          path = "sparql.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
          indentUnit = "  ";
          wordChars = "?:-";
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
                  "qlue-ls.wasm"
                  "oxigraph.wasm"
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
                  "oxigraph.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [
          {
            id = "run";
            title = "Answers";
            triggers = [ "run" ];
            kinds = [ "application/vnd.playground.table+json" ] ++ graph ++ [ diagnostics ];
            timeoutMs = 30000;
          }
          {
            id = "data";
            title = "Data";
            triggers = [
              "run"
              "demand"
            ];
            kinds = graph ++ [ diagnostics ];
          }
          (tests.output 20000)
        ];
        examples = [
          {
            name = "The nearest relatives of English";
            path = "examples/languages.rq";
            files = [
              {
                path = "languages.ttl";
                source = "examples/languages.ttl";
              }
            ];
            expected = {
              run = "examples/languages.expected";
              data = "examples/languages.data";
            };
          }
          {
            name = "Twice without a coast";
            path = "examples/landlocked.rq";
            files = [
              {
                path = "landlocked.ttl";
                source = "examples/landlocked.ttl";
              }
            ];
            expected.run = "examples/landlocked.expected";
          }
          {
            name = "Where to change buses";
            path = "examples/lines.rq";
            files = [
              {
                path = "lines.ttl";
                source = "examples/lines.ttl";
              }
            ];
            expected.run = "examples/lines.expected";
          }
          {
            name = "From teacher to pupil, however many steps";
            path = "examples/generations.rq";
            expected.run = "examples/generations.expected";
          }
          (tests.example "rq")
          {
            name = "A missing prefix";
            path = "examples/error.rq";
            expected.run = "examples/error.expected";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND MIT AND Apache-2.0 AND Unicode-3.0 AND Zlib AND ISC AND SunPro AND Apache-2.0 WITH LLVM-exception";
      };
    };
in
{
  flake.engines.sparql = cp.mkEngine "sparql" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      sparql = mkPackage pkgs;
      toolchain = (inputs.rust-overlay.lib.mkRustBin { } pkgs).stable."1.100.1".minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
      };
      notices = import ./_crates/released.nix { inherit pkgs; };
    in
    {
      inherit (libraries pkgs) toolchains;

      packages = {
        inherit sparql;

        oxigraph-notices = notices {
          inherit toolchain;
          name = "oxigraph";
          package = "oxigraph-js";
          version = oxigraphVersion;
          owner = "oxigraph";
          repo = "oxigraph";
          hash = "sha256-0gr5JQ6AO0loAKl7Z/McltpbCUye3usQelT2hVTGmwU=";
          cargoHash = "sha256-gxs9u81mfw5KD742c2xKa0SEWMJcsI2vKPN4z+o61A4=";
        };
        qlue-ls-notices = notices {
          inherit toolchain;
          name = "qlue-ls";
          package = "qlue-ls";
          version = qlueVersion;
          owner = "qlever-dev";
          repo = "qlue-ls";
          hash = "sha256-F2cUiWuINHYF5TAziaMfrOkKZkDCc4iwWOKxsb1yrW0=";
          cargoHash = "sha256-iRGR7X1phPlEH9osIQU5ZOOKoJG1xK11lqIgubZJZbo=";
          # Two crates of qlue-ls' author name a file and no licence. It is the MIT licence.
          changes.postConfigure = ''
            for crate in $NIX_BUILD_TOP/*-vendor/source-registry-0/{lazy-sparql-result-reader,ntriples-parser}-*; do
              grep -q 'Permission is hereby granted, free of charge' $crate/LICENSE
              sed -i 's/^license-file = "LICENSE"$/license = "MIT"/' $crate/Cargo.toml
            done
          '';
        };

        sparql-grammar = config.npmTask {
          name = "sparql-grammar";
          files = [ (root + "/grammar.ts") ];
          script = "node languages/sparql/grammar.ts $TMPDIR/grammar";
          installPhase = ''
            cp -r $TMPDIR/grammar $out
            cp ${
              pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/stardog-union/stardog-vsc/3f1364b08bdbf4b4d77f123682db7d2b708b2f6e/stardog-rdf-grammars/LICENSE";
                hash = "sha256-p/TbMbhPfjLd4LiQyiwyrjTVRWIEzWwpmDT5JwK9Em0=";
              }
            } $out/sparql.tmLanguage.LICENSE.txt
          '';
        };

        sparql-workers = config.npmTask {
          name = "sparql-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            (root + "/logicians.ttl")
            ../../languages/answers.ts
            ../../languages/beside.ts
            ../../languages/show.ts
            ../../languages/text.ts
            tests.shared
          ];
          script = ''
            cp -r ${(libraries pkgs).directory} languages/sparql/node_modules
            node languages/sparql/build.ts ${oxigraphVersion} $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        sparql-conformance = cp.checkLanguage pkgs sparql {
          invalid.text = "SELECT ?x WHERE { ?x\n";
          diagnostic.text = "SELECT ?name WHERE { ?person foaf:name ?name }\n";
          hover = {
            text = "SELECT * WHERE { ?s ?p ?o FILTER(isLiteral(?o)) }\n";
            line = 0;
            character = 28;
            contains = "FILTER";
          };
          completion = {
            text = "PREFIX ex: <http://example.org/>\nSELECT * WHERE { ?s ex:adv }\n";
            line = 1;
            character = 26;
            label = "ex:advisor";
          };
        };
        sparql-behaviour = config.npmTask {
          name = "sparql-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/sparql/behaviour.check.ts ${sparql}";
        };
      };
    };
}
