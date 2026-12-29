# The AlphaTex language package (languages/alphatex, docs/plan.md L115): sheet music and guitar tab as a text,
# which alphaTab reads, draws and plays, and which its own language server checks:
#
#   packages.alphatex              the package directory: manifest.json, the two workers, alphaTab, its
#                                  instruments, the grammar and the examples, with the licences
#   packages.alphatex-workers      lsp.js, the language server, run.js, the outputs, and alphaTab's grammar
#   checks.alphatex-conformance    the conformance kit: errors, hover, completion, every example
#   checks.alphatex-behaviour      what is heard (pitch, length, loudness, when each note is marked), the wave of
#                                  each instrument, the pictures' words, the places of their notes, the files,
#                                  the verdicts
#                                  (languages/alphatex/behaviour.check.ts)
#
# Two workers, so that the editor answers while a long piece is played into a sound:
#   lsp   alphaTab's server as it is, behind a few lines that pass its messages on
#   run   the score, the sound, the files, the verdicts
# Both load `alphatab.js', alphaTab's own file as npm has it.
#
# The libraries come from npm's registry (_npm-tarballs.nix). The instruments are Sonivox's, which alphaTab ships beside its larger default: those have a
# licence of their own.
#
# Licences: alphaTab and its server MPL-2.0, the music font OFL-1.1 (run.js has its outlines), the instruments
# Apache-2.0, vscode-languageserver MIT. alphaTab asks that its logo in a score stays visible.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/alphatex;
  tests = import ./_tests.nix;

  # alphaTab and its language server are released together.
  version = "1.10.0";
  # The packages as a `node_modules' directory.
  libraries =
    pkgs:
    (import ./_npm-tarballs.nix { inherit lib pkgs; } "alphatex" {
      "@coderline/alphatab" = {
        inherit version;
        hash = "sha512-G+idVmESf0p7SI3JuUCF6zXZoN7plquSTAINSpx9fcoNfaLJID8VVeJ0yDQEmNa98dTs1f96BAz/0TjhdMrXJA==";
      };
      "@coderline/alphatab-language-server" = {
        inherit version;
        hash = "sha512-OFX3m+3+Zxb2ULm7zXFhsNQ5M5td+u/lqDpr9YSkaSvWFbba80viaOC/viLOWPHKC4V2kaCTMCvYTVjoOFH+nA==";
      };
      vscode-jsonrpc = {
        version = "10.0.2";
        hash = "sha512-U6K7wa1t8jTZf7eoHJLKSNdHE0oi9r/+/4TSXWPSLQ2FSQVMYLR5TvzQHrYjwW/lLjq0eTm+pi8vWz4jSV7o4w==";
      };
      vscode-languageserver = {
        version = "11.0.2";
        hash = "sha512-H9kpIzliLfhF+zWpixEQErHqcLzu2dC4iWL4Wdvls0WVWRfsEABntsAInZvJ8eikmftjIeQiASWgR9Gt/2eGuQ==";
      };
      vscode-languageserver-protocol = {
        version = "3.18.7";
        hash = "sha512-5oItSZDTTehe0zXzwJCFUMso6RfUb2FWVTFfQxAesV3nTbkY1hjW3O6q8872M9TACEXFcALaU5xU37sGudYI8g==";
      };
      vscode-languageserver-textdocument = {
        version = "1.0.16";
        hash = "sha512-qeNEuOi9a3qkqRf7Gfez2WL2VwlBTLCNekHBGO9kxPVUp9XuY15yfTJ9jwvOwKI0I2MhUUfZq95NSp+LK1CLQg==";
      };
      vscode-languageserver-types = {
        version = "3.18.6";
        hash = "sha512-DEDtik4YupS+nOg4JxqJ2H5ec/m4tTD9a5mGcBVGYkQKZQo1AIF3ZToiP8+A0kUzyhyqX5dMnPDEnhtmzts7GA==";
      };
    }).directory;

  diagnostics = "application/vnd.playground.diagnostics+json";
  file = "application/vnd.playground.file+json";
  outputs = [
    {
      id = "score";
      title = "Score";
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
      id = "sound";
      title = "Sound";
      triggers = [ "run" ];
      kinds = [
        "audio/wav"
        file
        "text/plain"
      ];
      parts = [
        {
          id = "wave";
          title = "Waveform";
          kinds = [ "audio/wav" ];
          view = "wave";
        }
      ];
      # Seven minutes of many instruments, on a phone.
      timeoutMs = 60000;
      params = [
        {
          id = "tempo";
          title = "Tempo (%)";
          type = "integer";
          default = 100;
          minimum = 25;
          maximum = 200;
        }
        {
          id = "metronome";
          title = "Metronome";
          type = "boolean";
          default = false;
        }
      ];
    }
    {
      id = "files";
      title = "Files";
      triggers = [ "demand" ];
      kinds = [
        file
        diagnostics
      ];
    }
    (tests.output 10000)
  ];

  example =
    name: file: more:
    {
      inherit name;
      path = "examples/${file}.atex";
      expected = {
        score = "examples/${file}.score";
        sound = "examples/${file}.sound";
      }
      // more.expected or { };
    }
    // removeAttrs more [ "expected" ];

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) alphatex-workers;
      worker = id: serves: files: {
        inherit id serves;
        variants = [
          {
            runtime = "js";
            entry = "${id}.js";
            files = [
              "${id}.js"
              "alphatab.js"
            ]
            ++ files;
            policy = "plain";
          }
        ];
      };
    in
    cp.mkLanguage pkgs {
      id = "alphatex";
      src = pkgs.runCommand "playground-alphatex-files" { } ''
        mkdir -p $out/examples
        cp ${alphatex-workers}/* $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/alphatex.nix";
            parts = [
              {
                name = "alphaTab ${version} and its language server";
                licence = "MPL-2.0";
                url = "https://github.com/CoderLine/alphaTab/archive/refs/tags/v${version}.tar.gz";
              }
            ];
          }
        } $out/alphatab.SOURCE.txt
        cd ${libraries pkgs}
        for text in */{LICENSE,License}*; do
          cp $text $out/$(dirname $text).LICENSE.txt
        done
        cd @coderline/alphatab
        cp LICENSE $out/alphatab.LICENSE.txt
        cp dist/alphaTab.min.js $out/alphatab.js
        cp dist/font/Bravura-OFL.txt $out/music-font.LICENSE.txt
        cp dist/soundfont/sonivox.sf3 $out/
        { cat dist/soundfont/sonivox-LICENSE.txt; printf '\n'
          cat ${pkgs.spdx-license-list-data.text}/text/Apache-2.0.txt; } > $out/sonivox.LICENSE.txt
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "AlphaTex";
        description = "Sheet music and guitar tab written as a text: alphaTab draws the score and plays it with its own instruments, and each note is marked in the score and the text while it sounds. Slower or faster, with a metronome, and as MIDI or Guitar Pro.";
        aliases = [ "alphatab" ];
        extensions = [
          ".atex"
          ".alphatex"
        ];
        version = "alphaTab ${version}";
        grammar = {
          scopeName = "source.alphatex";
          path = "alphatex.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "//";
            block = [
              "/*"
              "*/"
            ];
          };
          # `\title', `f-clef'
          wordChars = "\\-";
        };
        workers = [
          (worker "lsp" [ "lsp" ] [ ])
          (worker "run"
            [ "outputs" ]
            [
              {
                path = "sonivox.sf3";
                lazy = true;
              }
            ]
          )
        ];
        inherit outputs;
        groups = [
          {
            id = "music";
            title = "Score and sound";
            shows = [
              "sound"
              "sound.wave"
              "score"
            ];
          }
        ];
        examples = [
          (example "In the Hall of the Mountain King" "king" { })
          (example "Greensleeves, with its words" "greensleeves" { })
          (example "Rain on the window: a loop" "loop" { })
          (example "Four chords" "chords" { })
          (example "A riff with drums" "riff" { })
          (example "A round for two" "round" { })
          (example "Mistakes" "mistakes" { status = "error"; })
          (example "Tests" "tests" {
            tests = "examples/tests.tests.atex";
            expected.check = "examples/tests.check";
          })
        ];
        license = "(MIT OR Apache-2.0) AND MPL-2.0 AND OFL-1.1 AND Apache-2.0 AND MIT";
      };
    };
in
{
  flake.engines.alphatex = cp.mkEngine "alphatex" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      alphatex = mkPackage pkgs;
    in
    {
      toolchains.alphatab = {
        source = "npm:@coderline/alphatab";
        languages = [ "alphatex" ];
        inherit version;
        tag = "*";
      };

      packages = {
        inherit alphatex;
        alphatex-workers = config.npmTask {
          name = "alphatex-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            ../../languages/native-server.ts
            ../../languages/areas.ts
            ../../languages/show.ts
            tests.shared
          ];
          script = ''
            cp -r ${libraries pkgs} languages/alphatex/node_modules
            node languages/alphatex/build.ts ${version} $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        alphatex-conformance = cp.checkLanguage pkgs alphatex {
          invalid.text = "\\tempo quick\nC4.4\n";
          diagnostic.text = "0.7.4 0.1.4\n";
          hover = {
            text = "\\tempo 120\nC4.4\n";
            line = 0;
            character = 3;
            contains = "tempo change";
          };
          completion = {
            text = "\\ti";
            line = 0;
            character = 3;
            label = "\\title";
          };
        };
        alphatex-behaviour = config.npmTask {
          name = "alphatex-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/alphatex/behaviour.check.ts ${alphatex}";
        };
      };
    };
}
