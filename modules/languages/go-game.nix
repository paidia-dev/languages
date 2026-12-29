# The package of the board game Go (languages/go-game, docs/plan.md L100): a game in SGF, or a
# diagram in the notation of Sensei's Library, drawn as a board. Its id is `go-game', since `go' is
# the programming language.
#
#   packages.go-game             the package directory: manifest.json, the worker, the grammar, the
#                                examples and the libraries' licences
#   packages.go-game-libraries   the npm packages that know the notation and the rules, unpacked
#   packages.go-game-worker      server.js, the worker bundled with them
#   checks.go-game-conformance   the conformance kit: errors, hover, completion, every example
#   checks.go-game-behaviour     each doubtful move and each fault of the text with its place, the
#                                board at the cursor, marks, and a long game's size
#                                (languages/go-game/behaviour.check.ts)
#
# One worker serves the editor and the outputs: every answer takes a few milliseconds.
#
# What is pinned and why: four npm packages by version and hash. @sabaki/sgf (with doken, its
# tokenizer) reads SGF, @sabaki/go-board has the rules, slf-parser reads the diagrams. To move one,
# change its version and hash here. Nothing evaluates JavaScript, so the policy is `plain'.
#
# Licences: all four are MIT; the drawing and the grammar are the package's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/go-game;

  libraries = {
    "@sabaki/sgf" = {
      version = "3.6.0";
      hash = "sha512-/hECCELH4j6bmcZ5KbEi60HS5AcsxyPdge8P0ACjr1ExxX/e0FmOh2LNkjPjdDDfsNJes2gJ7nlqvVyW+XYLnw==";
    };
    "@sabaki/go-board" = {
      version = "1.5.0";
      hash = "sha512-OlMeT64zhGH8hJ882MD2VeZ/kSVp6EGw2EuEqkuAueSO7hg3+6Ry2sqHd4N3X5Fl8oYabowSb54hC+/X9O6RcA==";
    };
    doken = {
      version = "1.0.2";
      hash = "sha512-JSVsMxaB5yikb6wBDQTGIcyNyUytrYQE7WGyGAC0EoFunUTV7Wag4p5JC2bXKuTfD7t847dy7TWcwyETUbYAiw==";
    };
    slf-parser = {
      version = "0.1.0";
      hash = "sha512-4Weu8aiFAutsMa4sr0pfEWs2cfiWhysa0XXdGXD7QOdzqx0yZ8UglS5y63v7KO77g//K/oqczopYQpYFyW5C9w==";
    };
  };
  version = "SGF 4, @sabaki/go-board ${libraries."@sabaki/go-board".version}";

  board = [
    "image/svg+xml"
    "text/plain"
  ];
  output =
    id: title: kinds: more:
    {
      inherit id title;
      # Each is drawn again as the reader types.
      triggers = [
        "run"
        "change"
      ];
      kinds = kinds ++ [ "application/vnd.playground.diagnostics+json" ];
      timeoutMs = 10000;
    }
    // more;
  outputs = [
    (output "position" "Position" board {
      triggers = [
        "run"
        "change"
        "demand"
      ];
      needs = "position";
      follow = "cursor";
    })
    (output "game" "Game" (board ++ [ "application/vnd.playground.trace+json" ]) { })
    (output "moves" "Moves" [ "application/vnd.playground.table+json" ] { })
  ];

  examples = [
    {
      name = "Move 37";
      file = "move-37";
    }
    {
      name = "A ladder";
      file = "ladder";
    }
    {
      name = "A ko";
      file = "ko";
      game = true;
    }
    {
      name = "A snapback";
      file = "snapback";
    }
    {
      name = "Life and death";
      file = "life-and-death";
    }
    {
      name = "A diagram";
      file = "diagram";
      game = true;
    }
    {
      name = "Mistakes";
      file = "mistakes";
    }
  ];

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) go-game-libraries go-game-worker;
      source = {
        name = "Go (board game)";
        description = "The board game Go in your browser: a game in SGF, or a diagram as people type it on Sensei's Library, drawn as a board that follows the cursor. The game goes step by step with what each move takes, and a move that the rules forbid is underlined with the reason. Repetitions longer than a ko are not looked for, no score is counted, and nothing plays against you.";
        inherit version outputs;
        aliases = [
          "sgf"
          "baduk"
          "weiqi"
          "goban"
        ];
        extensions = [ ".sgf" ];
        grammar = {
          scopeName = "source.go-game";
          path = "go-game.tmLanguage.json";
        };
        editor = {
          brackets = [
            [
              "("
              ")"
            ]
            [
              "["
              "]"
            ]
          ];
          quotes = [ ];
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
                runtime = "js";
                entry = "server.js";
                files = [ "server.js" ];
                policy = "plain";
              }
            ];
          }
        ];
        examples = map (e: {
          inherit (e) name;
          path = "examples/${e.file}.sgf";
          expected = lib.genAttrs (
            [
              "position"
              "moves"
            ]
            ++ lib.optional (e.game or false) "game"
          ) (output: "examples/${e.file}.${output}");
        }) examples;
        license = "(MIT OR Apache-2.0) AND MIT";
      };
      src = pkgs.runCommand "playground-go-game-files" { } ''
        mkdir $out
        cp ${go-game-worker}/server.js ${root}/go-game.tmLanguage.json $out/
        cp -r ${root}/examples $out/
        ${lib.concatMapStrings (name: ''
          cp ${go-game-libraries}/${name}/LICENSE $out/${baseNameOf name}.LICENSE.txt
        '') (lib.attrNames libraries)}
      '';
    in
    cp.mkLanguage pkgs {
      id = "go-game";
      inherit src source;
    };
in
{
  flake.engines.go-game = cp.mkEngine "go-game" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
    in
    {
      toolchains = lib.mapAttrs' (
        name:
        { version, ... }:
        lib.nameValuePair (baseNameOf name) {
          source = "npm:${name}";
          languages = [ "go-game" ];
          inherit version;
        }
      ) libraries;

      packages = {
        go-game = package;

        go-game-libraries = pkgs.runCommand "go-game-libraries" { } (
          lib.concatStrings (
            lib.mapAttrsToList (
              name:
              { version, hash }:
              ''
                mkdir -p $out/${name}
                tar xzf ${
                  pkgs.fetchurl {
                    url = "https://registry.npmjs.org/${name}/-/${baseNameOf name}-${version}.tgz";
                    inherit hash;
                  }
                } --strip-components=1 -C $out/${name}
              ''
            ) libraries
          )
        );

        go-game-worker = config.npmTask {
          name = "go-game-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            ../../languages/show.ts
          ];
          # A copy, so that the comments in the bundle name a path of the build, not of the store.
          script = ''
            cp -r --no-preserve=mode ${config.packages.go-game-libraries} libraries
            node languages/go-game/build.ts "${version}" $PWD/libraries $TMPDIR/worker
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        go-game-conformance = cp.checkLanguage pkgs package {
          invalid.text = "(;SZ[9];B[ee";
          diagnostic.text = "(;SZ[9];B[ee];W[ee])";
          hover = {
            text = "(;SZ[19];B[pd])";
            line = 0;
            character = 11;
            contains = "Black 1 at Q16";
          };
          completion = {
            text = "(;SZ[9];";
            line = 0;
            character = 8;
            label = "AB";
          };
        };
        go-game-behaviour = config.npmTask {
          name = "go-game-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/go-game/behaviour.check.ts ${package}";
        };
      };
    };
}
