# The package for GitHub Actions (languages/github-actions, docs/plan.md L101): a workflow, checked by GitHub's
# own language server and explained with GitHub's own parser. Nothing of a workflow runs:
#
#   packages.github-actions              the package directory: manifest.json, the two workers, the grammar and
#                                        the examples, with the licences
#   packages.github-actions-workers      lsp.js, the language server, and run.js, the outputs, each with the
#                                        libraries in it
#   checks.github-actions-conformance    the conformance kit: errors, hover, completion, every example
#   checks.github-actions-behaviour      the event and the branch that a page names, filters, what only a run
#                                        knows (languages/github-actions/behaviour.check.ts)
#
# Two workers, since the server is large and a page without an editor needs only the outputs:
#   lsp   GitHub's server as it is, behind a few lines that pass its messages on
#   run   the graph of the jobs, the triggers, the values of the expressions
#
# The libraries come from npm's registry (_npm-tarballs.nix). The server's client for GitHub's API (@octokit/*)
# stays out: it has no use without a network (languages/github-actions/offline.ts).
#
# The grammar is that of GitHub's extension for VS Code: its YAML, with its expressions put into the same file.
#
# Licences: GitHub's libraries, the extension, vscode-languageserver and cronstrue MIT, yaml ISC.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/github-actions;

  # GitHub releases its four libraries together.
  version = "0.3.62";
  libraries = {
    "@actions/languageserver" = {
      inherit version;
      hash = "sha512-YIZCN5fXO8rEcCv93xeHYieFUSMxKaZCHLt1oZBCFtBPf72oY1dOzCqg557vkuoR+lPVWyjKPVz0SUSINncskw==";
    };
    "@actions/languageservice" = {
      inherit version;
      hash = "sha512-yo61nIAtIln/zNXHtgnGqJiKtz9G18vaO5eWrfUl0VEvWRoIhPJF7Hr2vBZVuaqnoslXpfLRl28W36h+mdhniw==";
    };
    "@actions/workflow-parser" = {
      inherit version;
      hash = "sha512-Y+vzxXYDcx3KqoyA8WDxmwWC9kH2e6SLpdSNG7CxDh5qfPDrOIkuqhRdYPwm/aolmXts0/h5tIVQbBoC8vjPkA==";
    };
    "@actions/expressions" = {
      inherit version;
      hash = "sha512-z3cIOc3phey4kAUZeVQaAlphewdR3UGp68wyC9KKypMGS4RYTi+jr/qxTzKGV+CI5HIb7WwJn/8yuORNyOuV2w==";
    };
    cronstrue = {
      version = "2.61.0";
      hash = "sha512-ootN5bvXbIQI9rW94+QsXN5eROtXWwew6NkdGxIRpS/UFWRggL0G5Al7a9GTBFEsuvVhJ2K3CntIIVt7L2ILhA==";
    };
    vscode-jsonrpc = {
      version = "8.1.0";
      hash = "sha512-6TDy/abTQk+zDGYazgbIPc+4JoXdwC8NHU9Pbn4UJP1fehUyZmM4RHp5IthX7A6L5KS30PRui+j+tbbMMMafdw==";
    };
    vscode-languageserver = {
      version = "8.1.0";
      hash = "sha512-eUt8f1z2N2IEUDBsKaNapkz7jl5QpskN2Y0G01T/ItMxBxw1fJwvtySGB9QMecatne8jFIWJGWI61dWjyTLQsw==";
    };
    vscode-languageserver-protocol = {
      version = "3.17.3";
      hash = "sha512-924/h0AqsMtA5yK22GgMtCYiMdCOtWTSGgUOkgEDX+wk2b0x4sAfLiO4NxBxqbiVtz7K7/1/RgVrVI0NClZwqA==";
    };
    vscode-languageserver-textdocument = {
      version = "1.0.16";
      hash = "sha512-qeNEuOi9a3qkqRf7Gfez2WL2VwlBTLCNekHBGO9kxPVUp9XuY15yfTJ9jwvOwKI0I2MhUUfZq95NSp+LK1CLQg==";
    };
    vscode-languageserver-types = {
      version = "3.17.3";
      hash = "sha512-SYU4z1dL0PyIMd4Vj8YOqFvHu7Hz/enbWtpfnVbJHU4Nd1YNYx8u0ennumc6h48GQNeOLxmwySmnADouT/AuZA==";
    };
    vscode-uri = {
      version = "3.2.0";
      hash = "sha512-m2gXo3bn0G1kT9InzMf07fTbqMbGtyckj3bH5ktLO+1Ssv+yiATZ4dhwaQv9UZWxJh6E9IFGnQyjgWVDWVBDrg==";
    };
    yaml = {
      version = "2.9.1";
      hash = "sha512-3NxN8+78OdzbT7C/WjGsyfPAtJaN3FNDsWxv7Y7mcDsT/oOmgW8BpyQQFFBnvZE3j9Y2Sdz1ULFLezL7Eb2yFw==";
    };
  };
  directory =
    pkgs: (import ./_npm-tarballs.nix { inherit lib pkgs; } "github-actions" libraries).directory;

  extension = "release-v0.32.4";
  fromExtension =
    pkgs: path: hash:
    pkgs.fetchurl {
      url = "https://raw.githubusercontent.com/github/vscode-github-actions/${extension}/${path}";
      inherit hash;
    };

  # Each the same in all outputs, so that the reader sets it once.
  params = [
    {
      id = "event";
      title = "Event";
      type = "string";
      default = "";
      maxLength = 60;
    }
    {
      id = "ref";
      title = "Branch or tag";
      type = "string";
      default = "";
      maxLength = 200;
    }
  ];
  output = id: title: kind: {
    inherit id title;
    triggers = [
      "run"
      "change"
    ];
    kinds = [
      kind
      "text/plain"
      "application/vnd.playground.diagnostics+json"
    ];
  };
  outputs = [
    (output "jobs" "Jobs" "application/vnd.playground.graph+json" // { inherit params; })
    (output "triggers" "Triggers" "application/vnd.playground.table+json")
    (output "expressions" "Expressions" "application/vnd.playground.table+json" // { inherit params; })
  ];

  example =
    name: file: more:
    {
      inherit name;
      path = "examples/${file}.yml";
      expected = lib.genAttrs (map (o: o.id) outputs) (id: "examples/${file}.${id}");
    }
    // more;

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) github-actions-workers;
      worker = id: serves: {
        inherit id serves;
        variants = [
          {
            runtime = "js";
            entry = "${id}.js";
            files = [ "${id}.js" ];
            policy = "plain";
          }
        ];
      };
    in
    cp.mkLanguage pkgs {
      id = "github-actions";
      src =
        pkgs.runCommand "playground-github-actions-files"
          {
            nativeBuildInputs = [ pkgs.jq ];
            yaml =
              fromExtension pkgs "language/syntaxes/yaml.tmLanguage.json"
                "sha256-sz7N7Bhus3QMTIrns2DbF5CRWDI20kgymdi+ufHnM4c=";
            expressions =
              fromExtension pkgs "language/syntaxes/expressions.tmGrammar.json"
                "sha256-5EqYfaj+GcEOlKzh0GpqPEMgG0JU9IxGx+JnxBf90wc=";
            licence = fromExtension pkgs "LICENSE" "sha256-MtC64kGfAU9QZq9ZFSZMlm79t7bn/o+Qz4fcdcWo1tA=";
          }
          ''
            mkdir -p $out/examples
            cp ${github-actions-workers}/{lsp,run}.js $out/
            jq --slurp '.[1] as $e | .[0]
              | .repository += $e.repository
              | .injections = { ($e.injectionSelector): { patterns: $e.patterns } }' \
              $yaml $expressions > $out/github-actions.tmLanguage.json
            cp $licence $out/github-actions.tmLanguage.LICENSE.txt
            cd ${directory pkgs}
            for text in */{LICENSE,License}* @*/*/LICENSE; do
              name=$(dirname $text)
              cp $text $out/''${name##*/}.LICENSE.txt
            done
            cp ${root}/examples/* $out/examples/
          '';
      source = {
        name = "GitHub Actions";
        description = "Workflows of GitHub Actions, checked by GitHub's own language server: the jobs as a graph, when they start, and the values of the expressions that are known beforehand. Nothing runs, and GitHub is not asked: whether an action, a secret or a runner exists is not checked.";
        aliases = [ "actions" ];
        extensions = [ ".yml" ];
        version = "GitHub's language server ${version}";
        grammar = {
          scopeName = "source.github-actions-workflow";
          path = "github-actions.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
          indentAfter = [ ":" ];
          # `runs-on', `pull-requests'
          wordChars = "-";
        };
        workers = [
          (worker "lsp" [ "lsp" ])
          (worker "run" [ "outputs" ])
        ];
        inherit outputs;
        examples = [
          (example "Two checks, then publish" "ci" { })
          (example "The level of a river, every morning" "schedule" { })
          (example "What an expression is worth" "expressions" { })
          (example "A release, with another workflow" "release" { })
          (example "Mistakes that GitHub refuses" "mistakes" { status = "error"; })
        ];
        license = "(MIT OR Apache-2.0) AND MIT AND ISC";
      };
    };
in
{
  flake.engines.github-actions = cp.mkEngine "github-actions" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      github-actions = mkPackage pkgs;
    in
    {
      toolchains = {
        github-actions = {
          source = "npm:@actions/languageserver";
          languages = [ "github-actions" ];
          inherit version;
          tag = "*";
        };
        vscode-github-actions = {
          source = "https://github.com/github/vscode-github-actions";
          languages = [ "github-actions" ];
          version = lib.removePrefix "release-v" extension;
          tag = "release-v*";
        };
      };

      packages = {
        inherit github-actions;
        github-actions-workers = config.npmTask {
          name = "github-actions-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            ../../languages/native-server.ts
            ../../languages/show.ts
          ];
          script = ''
            cp -r ${directory pkgs} languages/github-actions/node_modules
            node languages/github-actions/build.ts ${version} $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        github-actions-conformance = cp.checkLanguage pkgs github-actions {
          invalid.text = "on: push\njobs:\n  a:\n    runs-on: [\n";
          diagnostic.text = "on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout\n";
          hover = {
            text = "on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: ls\n";
            line = 3;
            character = 6;
            contains = "type of machine";
          };
          completion = {
            text = "on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    \n    steps:\n      - run: ls\n";
            line = 4;
            character = 4;
            label = "timeout-minutes";
          };
        };
        github-actions-behaviour = config.npmTask {
          name = "github-actions-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/github-actions/behaviour.check.ts ${github-actions}";
        };
      };
    };
}
