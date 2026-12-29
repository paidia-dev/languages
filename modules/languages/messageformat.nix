# The MessageFormat 2 package (languages/messageformat, docs/plan.md L102): a message of Unicode's
# MessageFormat 2, formatted for languages and values by the library `messageformat`:
#
#   packages.messageformat              the package directory: manifest.json, the worker, the grammar and the
#                                       examples, with the library's licence
#   packages.messageformat-worker       worker.js, with the library in it
#   checks.messageformat-conformance    the conformance kit: errors, hover, completion, formatting, every example
#   checks.messageformat-behaviour      the words of each mistake, the number, languages and values that a page
#                                       names, and that the library takes every option that the editor offers
#                                       (languages/messageformat/behaviour.check.ts)
#   checks.messageformat-tests          a page's tests
#
# One worker answers the editor and the outputs: it reads a text once for both, and nothing in it can run without
# an end. Numbers, dates and plural forms are the browser's own (`Intl`), so no data of languages is shipped.
#
# The library comes from npm's registry (_npm-tarballs.nix).
#
# Licences: the library Apache-2.0. The grammar is the package's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/messageformat;
  tests = import ./_tests.nix;

  version = "4.1.0";
  library =
    pkgs:
    import ./_npm-tarballs.nix { inherit lib pkgs; } "messageformat" {
      messageformat = {
        inherit version;
        hash = "sha512-ZLId0BYfsNhC6/MRwVFw1yTLgG9cbJwfTsjYSS2C59PdfJWVRsX7hthADvsXefBtTg2FKso0VAJmMJJOtnJ75w==";
      };
    };

  output = id: title: kinds: {
    inherit id title;
    triggers = [
      "run"
      "change"
    ];
    takes = [ "argv" ];
    kinds = kinds ++ [
      "text/plain"
      "application/vnd.playground.diagnostics+json"
    ];
  };
  outputs = [
    (
      output "message" "Message" [ "application/vnd.playground.code+json" ]
      // {
        params = [
          {
            id = "number";
            title = "Number";
            type = "number";
            default = 1;
            minimum = 0;
            maximum = 1000000000;
          }
        ];
      }
    )
    (output "forms" "All forms" [ "application/vnd.playground.table+json" ])
    (tests.output 20000)
  ];

  example =
    name: file: more:
    lib.recursiveUpdate {
      inherit name;
      path = "examples/${file}.mf2";
      expected = {
        message = "examples/${file}.message";
        forms = "examples/${file}.forms";
      };
    } more;

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) messageformat-worker;
    in
    cp.mkLanguage pkgs {
      id = "messageformat";
      src = pkgs.runCommand "playground-messageformat-files" { } ''
        mkdir -p $out/examples
        cp ${messageformat-worker}/worker.js ${root}/messageformat.tmLanguage.json $out/
        cp ${(library pkgs).directory}/messageformat/LICENSE $out/messageformat.LICENSE.txt
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "MessageFormat 2";
        description = "Messages of Unicode's MessageFormat 2, formatted for any language and value, with every plural form at once. The arguments are languages and values, as in `pl count=2`. Functions of a program's own are not known.";
        aliases = [ "mf2" ];
        extensions = [ ".mf2" ];
        version = "messageformat ${version}";
        grammar = {
          scopeName = "source.messageformat";
          path = "messageformat.tmLanguage.json";
        };
        editor = {
          wordChars = "-";
          # Most of a line is what a person reads.
          wrap = true;
        };
        workers = [
          {
            id = "messageformat";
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
        examples = [
          (example "Happy 1st, 2nd, 3rd birthday" "birthday" {
            argv = [
              "en"
              "age=21"
            ];
          })
          (example "Ana and three others are coming" "guests" {
            argv = [
              "en"
              "name=Ana"
              "guests=4"
            ];
          })
          (example "In Polish the verb changes too" "polish" {
            argv = [
              "pl"
              "count=3"
            ];
          })
          (example "Counting dogs in Welsh" "dogs" {
            argv = [
              "cy"
              "dogs=2"
            ];
          })
          (example "An invitation in Spanish" "wedding" {
            argv = [
              "es"
              "name=Lucía"
              "gender=feminine"
            ];
          })
          (example "A marathon in six languages" "race" {
            argv = [
              "en"
              "de"
              "fr"
              "hi"
              "ar-EG"
              "ja"
              "km=42.195"
              "price=1250"
              "day=2027-04-11T09:00"
            ];
          })
          (example "Two mistakes" "mistakes" { status = "error"; })
          (example "Tests" "tests" {
            expected.check = "examples/tests.check";
            tests = "examples/tests.tests.mf2";
          })
        ];
        license = "(MIT OR Apache-2.0) AND Apache-2.0";
      };
    };
in
{
  flake.engines.messageformat = cp.mkEngine "messageformat" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      messageformat = mkPackage pkgs;
    in
    {
      inherit (library pkgs) toolchains;

      packages = {
        inherit messageformat;
        messageformat-worker = config.npmTask {
          name = "messageformat-worker";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/show.ts
            tests.shared
          ];
          script = ''
            cp -r ${(library pkgs).directory} languages/messageformat/node_modules
            node languages/messageformat/build.ts ${version} $TMPDIR/worker
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        messageformat-conformance = cp.checkLanguage pkgs messageformat {
          invalid.text = "Hello {$name\n";
          diagnostic.text = "Hello {$name\n";
          hover = {
            text = "You have {$count :number} files.\n";
            line = 0;
            character = 20;
            contains = "plural forms";
          };
          completion = {
            text = "You have {$count :nu\n";
            line = 0;
            character = 20;
            label = "number";
          };
          wordCompletion = {
            text = "{$day :date fields=year-\n";
            line = 0;
            character = 24;
            label = "year-month-day";
          };
        };
        messageformat-behaviour = config.npmTask {
          name = "messageformat-behaviour";
          full = true;
          files = [
            (root + "/behaviour.check.ts")
            (root + "/words.ts")
          ];
          script = "node languages/messageformat/behaviour.check.ts ${messageformat}";
        };
        messageformat-tests = tests.check config {
          id = "messageformat";
          package = messageformat;
        };
      };
    };
}
