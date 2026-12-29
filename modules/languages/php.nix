# The PHP language package (languages/php, docs/plan.md L36):
#
#   packages.php            the package directory: manifest.json, the two
#                           workers, PHP's interpreter, its library's
#                           declarations, the grammar and the examples, with
#                           their licences
#   packages.php-wasm       php.js and php.wasm: PHP's release source built with
#                           the options of php.net's own browser build
#                           (_php/php.nix), and the licences of what they hold
#   packages.php-lib        the same before the link: PHP's embed library, headers
#                           and stubs
#   packages.php-stubs      library.json: PHP's functions, classes and constants
#                           with their declarations, from the `*.stub.php` files of
#                           its source (languages/php/stubs.php, run by php-wasm)
#   packages.php-grammar    the grammar, from Shiki
#   packages.php-workers    lsp.js and run.js, the two workers bundled
#   checks.php-conformance  the conformance kit: a diagnostic, hover and
#                           completion, every example, cancellation
#   checks.php-input        a stdin line and an argument reach the program, and
#                           what PHP itself says of messages and exits
#                           (languages/php/input.check.ts)
#   checks.php-tests        PHP's own tests of what is built, from the release's
#                           source, against the list of those that fail or are
#                           skipped here and why (languages/php/phpt.check.ts,
#                           phpt.known)
#
# Two workers (the framework's docs/protocol.md §3), on the same module:
#   lsp   compiles the text as `php -l` does, for diagnostics; hover and
#         completion from library.json and a scan of the text.
#   run   `run`: PHP's command-line interpreter, a fresh instance per run.
# Two, not one, so that a program that never ends restarts the runner and not
# the editor's diagnostics.
#
# `document.terminator` (`?>`) ends a hidden setup or prelude: each is a PHP
# file written without a closing tag, as the reader's own code is, which begins
# with `<?php` again. A run gives them to PHP as a file of their own
# (languages/php/files.ts).
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/php;

  php = pkgs: import ./_php/php.nix { inherit pkgs; };

  runOutput = {
    id = "run";
    title = "Output";
    triggers = [ "run" ];
    takes = [
      "stdin"
      "argv"
    ];
    kinds = [
      "text/x-ansi"
      "text/html"
      "application/vnd.playground.diagnostics+json"
    ];
    # A site can show the drawn page alone (`run.page`), or what was printed.
    parts = [
      {
        id = "stdout";
        title = "Printed";
        kinds = [ "text/x-ansi" ];
        stream = "stdout";
      }
      {
        id = "stderr";
        title = "Errors";
        kinds = [ "text/x-ansi" ];
        stream = "stderr";
      }
      {
        id = "page";
        title = "Page";
        kinds = [ "text/html" ];
      }
      {
        id = "problems";
        title = "Problems";
        kinds = [ "application/vnd.playground.diagnostics+json" ];
      }
    ];
    timeoutMs = 20000;
  };

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        php-grammar
        php-stubs
        php-wasm
        php-workers
        ;
      source = {
        name = "PHP";
        description = "PHP 8.6 in your browser: PHP's own command-line interpreter on WebAssembly, which also checks the code as you type. With mbstring, iconv, bcmath, XML, sessions and SQLite; without intl, gd, zlib, sodium, openssl, gmp, curl and mysqli. The network, other programs, threads and fibers do not exist there. A web page that a program prints is drawn below its text.";
        aliases = [ ];
        extensions = [ ".php" ];
        inherit (php pkgs) version;
        document.terminator = "?>";
        grammar = {
          scopeName = "source.php";
          path = "php.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "//";
            block = [
              "/*"
              "*/"
            ];
          };
          quotes = [
            "\""
            "'"
          ];
          indentUnit = "    ";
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
                  "php.js"
                  "php.wasm"
                  "library.json"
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
                  "php.js"
                  "php.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [ runOutput ];
        examples = [
          {
            name = "A month with its birthdays: a web page";
            path = "examples/calendar.php";
            expected = "examples/calendar.expected";
          }
          {
            name = "What to pack in July: an enum and match";
            path = "examples/suitcase.php";
            expected = "examples/suitcase.expected";
          }
          {
            name = "From a title to an address: the pipe operator";
            path = "examples/address.php";
            expected = "examples/address.expected";
          }
          {
            name = "No seat is sold twice: a database with PDO";
            path = "examples/database.php";
            expected = "examples/database.expected";
          }
          {
            name = "A warning and an uncaught exception: no beats to count";
            path = "examples/exception.php";
            expected = "examples/exception.expected";
            status = "error";
          }
          {
            name = "Input: two recipes, one shopping list";
            path = "examples/input.php";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
        ];
        # The package's own code, then PHP and what its sources hold of others (docs/plan.md
        # L36), the libraries linked in, Emscripten's runtime and the grammar.
        license = lib.concatStringsSep " AND " [
          "(MIT OR Apache-2.0)"
          "BSD-3-Clause"
          "BSD-2-Clause"
          "(BSD-3-Clause WITH PCRE2-exception)"
          "LGPL-2.1-or-later"
          "Apache-2.0"
          "(Apache-2.0 WITH LLVM-exception)"
          "MIT"
          "ISC"
          "Zlib"
          "CC0-1.0"
          "blessing"
          "(GPL-3.0-or-later WITH Bison-exception-2.2)"
          "SunPro"
          "dtoa"
          "TCL"
          "Apache-1.0"
          "OLDAP-2.8"
          "BSD-4-Clause-UC"
          "Beerware"
          "PostgreSQL"
          "Brian-Gladman-3-Clause"
          "LicenseRef-Scott-E-Lee"
        ];
      };
      src = pkgs.runCommand "playground-php-files" { } ''
        mkdir -p $out/examples
        cp ${php-workers}/{lsp,run}.js $out/
        cp ${php-wasm}/* ${(php pkgs).licences}/* $out/
        cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE
        cp ${php-stubs} $out/library.json
        cp ${php-grammar}/* $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "php" ])} $out/LICENSE.grammar
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/_php/php.nix";
            parts = [
              {
                name = "PHP ${source.version}, whose libmbfl and libbcmath are under the LGPL-2.1-or-later";
                licence = "BSD-3-Clause";
                url = "https://www.php.net/distributions/php-${source.version}.tar.xz";
              }
              {
                package = pkgs.libiconvReal;
                licence = "LGPL-2.1-or-later";
              }
            ];
          }
        } $out/php.SOURCE.txt
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "php";
      inherit src source;
    };
in
{
  flake.engines.php = cp.mkEngine "php" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
      built = php pkgs;
      # The workers' sources, without tests and checks.
      sources = lib.fileset.unions [
        (lib.fileset.fileFilter (
          f:
          (f.hasExt "ts" || f.name == "stubs.php")
          && !lib.hasSuffix ".test.ts" f.name
          && !lib.hasSuffix ".check.ts" f.name
        ) root)
        ../../languages/ended.ts
        ../../languages/own-names.ts
      ];
    in
    {
      toolchains.php = {
        source = "https://github.com/php/php-src";
        tag = "php-*";
      };

      packages = {
        php-wasm = built.wasm;
        php-lib = built.libphp;

        php-stubs = config.npmTask {
          name = "php-stubs";
          files = [ sources ];
          script = "node languages/php/stubs.ts ${built.wasm} ${built.libphp}/src $TMPDIR/library.json";
          installPhase = "cp $TMPDIR/library.json $out";
        };

        php-grammar = config.npmTask {
          name = "php-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/php/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        php-workers = config.npmTask {
          name = "php-workers";
          files = [ sources ];
          script = "node languages/php/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        php = package;
      };

      checks = {
        php-conformance = cp.checkLanguage pkgs package {
          invalid.text = "<?php\n$x = = 1;\n";
          diagnostic.text = "<?php\n$x = = 1;\n";
          definition = {
            text = "<?php\necho double(2);\nfunction double(int $n): int { return 2 * $n; }\n";
            line = 1;
            character = 7;
            target = {
              line = 2;
              character = 9;
            };
          };
          hover = {
            text = "<?php\necho str_repeat('a', 3);\n";
            line = 1;
            character = 8;
            contains = "function str_repeat(string $string, int $times): string";
          };
          completion = {
            text = "<?php\necho str_rep\n";
            line = 1;
            character = 12;
            label = "str_repeat";
          };
        };

        php-input = config.npmTask {
          name = "php-input";
          full = true;
          files = [
            (root + "/input.check.ts")
            (root + "/../late-lines.check.ts")
          ];
          script = "TZ=America/New_York node languages/php/input.check.ts ${package}";
        };

        php-tests = config.npmTask {
          name = "php-tests";
          files = [
            sources
            (root + "/phpt.check.ts")
            (root + "/phpt.known")
          ];
          script = ''
            mkdir $TMPDIR/php
            tar xJf ${built.src} -C $TMPDIR/php --strip-components=1
            node languages/php/phpt.check.ts ${built.wasm} $TMPDIR/php
          '';
        };
      };
    };
}
