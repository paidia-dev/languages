# The chess language package (languages/chess, docs/plan.md L99): a game in PGN, or a position in FEN,
# drawn as a board. chess.js knows the rules, doken cuts the text into tokens with their places, and the
# package reads variations and comments, draws, and says things in words:
#
#   packages.chess            the package directory: manifest.json, the worker, the grammar and the
#                             examples, with the licences
#   packages.chess-worker     worker.js, with both libraries in it
#   checks.chess-conformance  the conformance kit: errors, hover, completion, every example
#   checks.chess-behaviour    the board at the cursor, variations, positions, the words of each error,
#                             the fixes (languages/chess/behaviour.check.ts)
#
# One worker answers the editor and the outputs: it reads a text once for both, and nothing in it can run
# without an end. `position' has three triggers: Run, an edit, and the cursor. A run has no cursor in a
# page whose results are made at its build, so there it shows the end of the game (worker.ts).
#
# Both libraries come from npm's registry by their hashes. They are not in the npm lock, as nothing but
# this package uses them. The pieces are Colin M.L. Burnett's drawings (languages/chess/pieces.ts).
#
# Licences: chess.js BSD-2-Clause, doken MIT, the pieces BSD-3-Clause. The grammar is the package's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/chess;

  library =
    pkgs: name: version: hash:
    pkgs.runCommand "${name}-${version}" { inherit version; } ''
      mkdir $out
      tar xzf ${
        pkgs.fetchurl {
          url = "https://registry.npmjs.org/${name}/-/${name}-${version}.tgz";
          inherit hash;
        }
      } --strip-components=1 -C $out
    '';
  chessjs =
    pkgs:
    library pkgs "chess.js" "1.4.0"
      "sha512-BBJgrrtKQOzFLonR0l+k64A98NLemPwNsCskwb+29bRwobUa4iTm51E1kwGPbWXAcfdDa18nad6vpPPKPWarqw==";
  doken =
    pkgs:
    library pkgs "doken" "1.0.2"
      "sha512-JSVsMxaB5yikb6wBDQTGIcyNyUytrYQE7WGyGAC0EoFunUTV7Wag4p5JC2bXKuTfD7t847dy7TWcwyETUbYAiw==";

  diagnostics = "application/vnd.playground.diagnostics+json";
  outputs = [
    {
      id = "position";
      title = "Position";
      triggers = [
        "run"
        "change"
        "demand"
      ];
      needs = "position";
      follow = "cursor";
      kinds = [
        "image/svg+xml"
        "text/plain"
        diagnostics
      ];
    }
    {
      id = "game";
      title = "Game";
      triggers = [
        "run"
        "change"
      ];
      kinds = [
        "application/vnd.playground.trace+json"
        "image/svg+xml"
        "text/plain"
        diagnostics
      ];
    }
    {
      id = "moves";
      title = "Moves";
      triggers = [
        "run"
        "change"
      ];
      kinds = [
        "application/vnd.playground.table+json"
        "text/plain"
        diagnostics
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
      path = "examples/${file}";
      expected = {
        position = "examples/${file}.position";
        moves = "examples/${file}.moves";
      };
    }
    // lib.optionalAttrs (status != null) { inherit status; };

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) chess-worker;
    in
    cp.mkLanguage pkgs {
      id = "chess";
      src = pkgs.runCommand "playground-chess-files" { } ''
        mkdir -p $out/examples
        cp ${chess-worker}/worker.js ${root}/{chess.tmLanguage.json,pieces.LICENSE.txt} $out/
        cp ${chessjs pkgs}/LICENSE $out/chess.js.LICENSE.txt
        cp ${doken pkgs}/LICENSE $out/doken.LICENSE.txt
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "Chess";
        description = "Chess games in PGN and positions in FEN, drawn as a board that follows the cursor, with every move checked by chess.js. Variations, comments, marked squares and arrows are shown. Standard chess only, and no engine: nothing says which move is best.";
        aliases = [
          "pgn"
          "fen"
        ];
        extensions = [
          ".pgn"
          ".fen"
        ];
        version = "chess.js ${(chessjs pkgs).version}";
        grammar = {
          scopeName = "source.chess";
          path = "chess.tmLanguage.json";
        };
        editor = {
          comments.line = ";";
          # They would stand beside the numbers of the moves.
          lineNumbers = false;
          # `O-O', `c8=Q', `Nxf7+', `Rd8#'
          wordChars = "-=+#";
        };
        workers = [
          {
            id = "chess";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "js";
                entry = "worker.js";
                files = [ "worker.js" ];
                policy = "plain";
              }
            ];
          }
        ];
        inherit outputs;
        examples = map example [
          {
            name = "The Opera Game";
            file = "opera.pgn";
          }
          {
            name = "Scholar's mate, and how to avoid it";
            file = "scholar.pgn";
          }
          {
            name = "Saavedra's study";
            file = "saavedra.pgn";
          }
          {
            name = "Arrows and marked squares";
            file = "arrows.pgn";
          }
          {
            name = "Mate in two, White to move";
            file = "position.fen";
          }
          {
            name = "An illegal move";
            file = "illegal.pgn";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND BSD-2-Clause AND MIT AND BSD-3-Clause";
      };
    };
in
{
  flake.engines.chess = cp.mkEngine "chess" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      chess = mkPackage pkgs;
    in
    {
      toolchains = {
        chessjs = {
          source = "npm:chess.js";
          languages = [ "chess" ];
          inherit (chessjs pkgs) version;
          tag = "*";
        };
        doken = {
          source = "npm:doken";
          languages = [ "chess" ];
          inherit (doken pkgs) version;
          tag = "*";
        };
      };

      packages = {
        inherit chess;
        chess-worker = config.npmTask {
          name = "chess-worker";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/show.ts
          ];
          script = ''
            mkdir languages/chess/node_modules
            cp -r ${chessjs pkgs} languages/chess/node_modules/chess.js
            cp -r ${doken pkgs} languages/chess/node_modules/doken
            node languages/chess/build.ts ${(chessjs pkgs).version} $TMPDIR/worker
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        chess-conformance = cp.checkLanguage pkgs chess {
          invalid.text = "1. e4 e5 2. Nf5\n";
          diagnostic.text = "1. e4 e5 2. Nf5\n";
          hover = {
            text = "1. e4 e5 2. Nf3 Nc6\n";
            line = 0;
            character = 13;
            contains = "White's knight goes from g1 to f3.";
          };
          completion = {
            text = "1. e4 e5 2. N";
            line = 0;
            character = 13;
            label = "Nf3";
          };
          wordCompletion = {
            text = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-";
            line = 0;
            character = 36;
            label = "O-O";
          };
        };
        chess-behaviour = config.npmTask {
          name = "chess-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/chess/behaviour.check.ts ${chess}";
        };
      };
    };
}
