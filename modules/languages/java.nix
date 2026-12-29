# The Java language package (languages/java; docs/plan.md L38): OpenJDK's own
# javac in the browser, with TeaVM's compiler behind it, as TeaVM's author builds
# the two (konsoletyper/teavm-javac, which runs TeaVM's playground). Diagnostics
# as the reader types, the class files' bytecode, and Run: the class files are
# compiled to WebAssembly in the browser and run there.
#
#   engines.java pkgs { id ? ; name ? ; aliases ? }
#                            the package directory built by `lib.mkLanguage'
#   packages.java            that
#   packages.java-compiler   teavm-javac's distribution, built from its source
#                            with its own Gradle recipe (_java/compiler.nix)
#   packages.java-workers    lsp.js, run.js, the compiler's module, the two class
#                            libraries (languages/java/build.ts), the licences and
#                            the source of javac
#   packages.java-grammar    Shiki's Java grammar with its licence
#   checks.java-conformance  the conformance kit: a type error, every example,
#                            cancellation
#   checks.java-input        stdin, typed lines and arguments reach the program
#                            (languages/java/input.check.ts)
#   checks.java-files        classes and texts beside the code in a run, a page's tests and
#                            the editor (languages/java/files.check.ts, L91)
#   checks.java-tests        a page's tests: their verdicts, an exception, a loop
#                            (languages/java/tests.check.ts)
#   checks.java-bytecode     the bytecode listing against the JDK's own javap
#                            (languages/java/bytecode.check.ts)
#   checks.java-results      what programs print against the JDK's own `java', with
#                            the differences that are left (languages/java/results,
#                            results.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), each with the module:
#   lsp   javac's errors and warnings, with their ranges. teavm-javac has no API
#         for javac's trees and types, so hover is not served, and completion has the
#         names of classes and what follows one (`Math.'), from a list of the class
#         library made in the build (languages/class-names-gen.ts).
#   run   `run': javac, TeaVM, and the program's own WebAssembly module, with
#         stdin and arguments. `check': the same with the page's tests, in JUnit
#         5's form (languages/java/check.ts). `bytecode': what javac made, as `javap -c -p'
#         lists it, each instruction linked to its line.
# The module needs WebAssembly's garbage collection and exceptions, the variant's
# probes. TeaVM's runtime makes its calls between Java and JavaScript with
# `new Function', so the policy is `eval'.
#
# The class library is TeaVM's, with the collections and the reading and printing of
# numbers from OpenJDK, unchanged (_java/openjdk.sha256), and Apache Harmony's
# Scanner (_java/classlib): streams, records, java.time, text, regular expressions
# and files in the program's memory are there; the executors, virtual threads, the
# network, `ScopedValue' and stream gatherers are not. A public class of java.base or a
# member that Java has and the library lacks is said to be missing here
# (languages/java/sources.ts, missing.ts). Where a result was not Java's, a patch mends it
# (_java/library); docs/plan.md L38 says what still differs.
#
# A program that reads input it was not given before the run asks the reader for
# each line (`features = [ "input" ]', the framework's D97): TeaVM suspends the
# thread, so no JSPI is needed.
#
# Licences, each shipped beside the files: javac is OpenJDK's (GPL-2.0-only WITH
# Classpath-exception-2.0). The exception is what lets it be linked with TeaVM
# (Apache-2.0), so the build fails on a file of javac whose header does not grant
# it. The complete source of what is OpenJDK's, with the recipe and the patches, is
# in the package (`javac-source.tar.xz'), never loaded by a page. TeaVM's
# notices name the rest: ASM and jzlib (BSD-3-Clause), HPPC (Apache-2.0), Rhino
# (MPL-2.0), threeten-bp (BSD-3-Clause), CLDR's data (Unicode-3.0).
{
  lib,
  self,
  cp,
  ...
}:
let
  id = "java";
  root = ../../languages/java;

  files = import ./_files.nix;
  tests = import ./_tests.nix;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [
        "stdin"
        "argv"
      ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 60000;
    }
    (tests.output 60000)
    {
      id = "bytecode";
      title = "Bytecode";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.code+json"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 60000;
    }
  ];

  examples = [
    {
      name = "When you are 10,000 days old";
      file = "days";
    }
    {
      name = "Which way to the airport: records and patterns";
      file = "airport";
    }
    {
      name = "How hard was the training: streams";
      file = "zones";
    }
    {
      name = "An exception: half a cup is no whole number";
      file = "exception";
      status = "error";
    }
    {
      name = "A type error: a bill that does not fit";
      file = "type-error";
      status = "error";
    }
    {
      name = "Input: the steps of a week";
      file = "input";
      stdin = "examples/input.stdin";
    }
  ];

  probes = [
    "gc"
    "exnref"
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) java-grammar java-workers;
      source = {
        name = "Java";
        description = "Java 25 (LTS), compiled in your browser by OpenJDK's own javac: errors and warnings as you type, and its bytecode. TeaVM makes WebAssembly of the class files, with its class library and OpenJDK's collections: most of java.lang, java.util and java.time, but no thread pools, virtual threads, network, ScopedValue or stream gatherers. Threads take turns: a loop that waits for another must call Thread.yield() or sleep. A few results differ from Java's. It reads the files beside the code.";
        aliases = [ ];
        extensions = [ ".java" ];
        inherit outputs;
        readsFiles = true;
        version = "25";
        grammar = {
          scopeName = "source.java";
          path = "java.tmLanguage.json";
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
                  "compiler.wasm"
                  "sdk.bin"
                  # Comes with the first completion (D189).
                  {
                    path = "class-names.json";
                    lazy = true;
                  }
                ];
                inherit probes;
                policy = "eval";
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
                  "compiler.wasm"
                  "deobfuscator.wasm"
                  "sdk.bin"
                  "classlib.bin"
                ];
                features = [ "input" ];
                inherit probes;
                policy = "eval";
              }
            ];
          }
        ];
        examples =
          map (
            e:
            {
              inherit (e) name;
              path = "examples/${e.file}.java";
              expected = "examples/${e.file}.expected";
            }
            // lib.intersectAttrs {
              status = null;
              stdin = null;
            } e
          ) examples
          ++ [
            {
              name = "Files: did the backup run";
              path = "examples/files.java";
              expected = "examples/files.expected";
              files = [
                {
                  path = "Backup.java";
                  source = "examples/Backup.java";
                }
                {
                  path = "backups.txt";
                  source = "examples/backups.txt";
                }
              ];
            }
            (tests.example "java")
          ];
        # The package's own code; javac and OpenJDK's classes (GPL-2.0 with the Classpath
        # exception; JOpt Simple in it, MIT); TeaVM, HPPC and Joda-Time's data (Apache-2.0); ASM,
        # jzlib and threeten-bp (BSD-3-Clause); Rhino (MPL-2.0); CLDR's data
        # (Unicode-3.0); the grammar (MIT).
        license = "(MIT OR Apache-2.0) AND GPL-2.0-only WITH Classpath-exception-2.0 AND Apache-2.0 AND BSD-3-Clause AND MPL-2.0 AND Unicode-3.0 AND MIT";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp -r ${java-workers}/. $out/
        cp ${java-grammar}/java.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "java" ])} $out/java.tmLanguage.LICENSE
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; };
in
{
  flake.engines.${id} = cp.mkEngine id (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
      compiler = pkgs.callPackage ./_java/compiler.nix { };
      jdk = pkgs.jdk25_headless;

      # The texts of what the module links beside javac, at the versions TeaVM
      # takes; their jars carry none.
      notices =
        let
          raw = path: hash: {
            url = "https://raw.githubusercontent.com/${path}";
            inherit hash;
          };
        in
        lib.mapAttrs (_: pkgs.fetchurl) {
          "teavm.LICENSE" =
            raw "konsoletyper/teavm/${compiler.teavmVersion}/LICENSE" "sha256-z8d0m5b2O9McPEK1xHG/dWgUBT6EfBDz6wA0F7xSPTA=";
          "teavm.NOTICE" =
            raw "konsoletyper/teavm/${compiler.teavmVersion}/NOTICE" "sha256-bCszcqa+7n+6rUgiSKwPWtKwmdkv8qUowEJhzJwGNvQ=";
          "harmony.NOTICE" =
            raw "apache/harmony/02970cb7227a335edd2c8457ebdde0195a735733/classlib/NOTICE" "sha256-UZbIeydgvihZR4H13d4IFMoYj23rV6N+l7TVlQo3uy0=";
          "hppc.NOTICE" =
            raw "carrotsearch/hppc/0.10.0/NOTICE.txt" "sha256-sMVnXYsqzdOwYmdPOHGRiYm0+sbYAWvNhg8mQJ2E44g=";
          "rhino.LICENSE" =
            raw "mozilla/rhino/Rhino1_9_1_Release/LICENSE.txt" "sha256-raB4fye1geAklyoYtR25LI6FCNDwUBfRBKHHCmG1mVE=";
          "rhino.NOTICE" =
            raw "mozilla/rhino/Rhino1_9_1_Release/NOTICE.txt" "sha256-Mad+IRGNA7xEzOSQ4mDAnCWBj9jTYygUz+OppcS0XGg=";
          "jzlib.LICENSE" =
            raw "ymnk/jzlib/1.1.3/LICENSE.txt" "sha256-mqk+m8WK5COp5kdvYI7o9GBj9WeeO6wLxV8vSxDSQ+4=";
          "threetenbp.LICENSE" =
            raw "ThreeTen/threetenbp/v1.7.0/LICENSE.txt" "sha256-0bxTtJOjqzh7QnF+1cSxl2pQSJlvgRVCeBAL/4bTkzE=";
          "cldr.LICENSE" =
            raw "unicode-org/cldr/release-48/LICENSE" "sha256-tMCujvBPcFn5bOW74EZ/n+b22Bu+E1F3Ad/rlh+00LY=";
          "asm.LICENSE" = {
            url = "https://gitlab.ow2.org/asm/asm/-/raw/ASM_9_10_1/LICENSE.txt";
            hash = "sha256-KTtq83Hu4osP8W8DNOoZ4go9VSIUP6pLlbNGhVUHh5o=";
          };
        };
      openjdkClasses = lib.concatMapStringsSep "\n" (
        line: "    " + lib.last (lib.splitString "share/classes/" line)
      ) (lib.splitString "\n" (lib.trim (builtins.readFile ./_java/openjdk.sha256)));
      sources = pkgs.writeText "NOTICE" ''
        compiler.wasm links OpenJDK's javac with TeaVM and what TeaVM uses, as
        https://github.com/konsoletyper/teavm-javac builds them. The source, by part:

        javac: GPL-2.0-only WITH Classpath-exception-2.0 (openjdk.LICENSE), in
          javac-source.tar.xz here, with every change; JOpt Simple in it: MIT.
        TeaVM ${compiler.teavmVersion}: Apache-2.0, https://github.com/konsoletyper/teavm; in its class
          library threeten-bp (BSD-3-Clause), Joda-Time's time zones (Apache-2.0),
          CLDR's data (Unicode-3.0), jzlib 1.1.3 (BSD-3-Clause). Changed here, in its
          compiler and its class library, by the patches nix/library/*.patch in
          javac-source.tar.xz; and with Apache Harmony's Scanner and
          InputMismatchException (Apache-2.0), changed as each file says:
          nix/classlib there.
          Its JavaScript, in lsp.js and run.js, is changed in one expression:
          it compiles a program with "new WebAssembly.Module".
        OpenJDK's class library: GPL-2.0-only WITH Classpath-exception-2.0. These files of
          it, unchanged, are in the library that a program is linked with (classlib.bin,
          sdk.bin), and what of them it uses in the program; their source is in
          openjdk/src/java.base/share/classes in javac-source.tar.xz:
        ${openjdkClasses}
        Rhino 1.9.1: MPL-2.0, https://github.com/mozilla/rhino, tag Rhino1_9_1_Release.
          TeaVM changes only the names of its packages, to org.teavm.rhino.
        ASM: BSD-3-Clause, https://gitlab.ow2.org/asm/asm. HPPC 0.10.0: Apache-2.0.
      '';

      # What the package owes for javac and the classes of OpenJDK's library
      # (GPL-2.0, sections 1 to 3): its texts, and the complete source of what the
      # package holds of it, with the recipe that builds the module and every patch.
      # Fails on a file whose header does not grant the Classpath exception.
      javacSource = pkgs.runCommand "java-javac-source" { } ''
        cd ${compiler.jdkSource}
        if find src make -type f \( -name '*.java' -o -name '*.properties' -o -name '*.properties-template' \) \
          -exec grep -L '"Classpath" exception' {} + | grep .
        then
          echo "these files of OpenJDK do not grant the Classpath exception" >&2
          exit 1
        fi
        mkdir -p $TMPDIR/javac-source/openjdk $out
        cp --parents -r LICENSE ADDITIONAL_LICENSE_INFO ASSEMBLY_EXCEPTION make src $TMPDIR/javac-source/openjdk/
        chmod -R u+w $TMPDIR/javac-source
        # Data of `--release' and the manual pages, which the module does not hold.
        rm -r $TMPDIR/javac-source/openjdk/src/jdk.compiler/share/{data,man}
        cp -r ${compiler.src} $TMPDIR/javac-source/teavm-javac
        cp -r ${./_java} $TMPDIR/javac-source/nix
        cp ${pkgs.writeText "README" ''
          openjdk/ (OpenJDK ${compiler.jdkRevision}) is the source of the javac in
          compiler.wasm and, in src/java.base/share/classes/{java,jdk/internal/math}, of the
          classes that nix/openjdk.sha256 lists, which are in classlib.bin and sdk.bin as they are.
          The recipe in teavm-javac/ compiles both. That project changed javac as it compiles it, the
          last time on 2026-11-08: compiler/src/main/java/org/teavm/javac/Patches.java. The patches
          in nix/ change the recipe and TeaVM, not javac; nix/compiler.nix builds with them.
        ''} $TMPDIR/javac-source/README
        tar -C $TMPDIR --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode=u+rwX,go+rX,go-w \
          -c javac-source | ${pkgs.xz}/bin/xz -9e > $out/javac-source.tar.xz
        cp LICENSE $out/openjdk.LICENSE
        cp ADDITIONAL_LICENSE_INFO $out/openjdk.ADDITIONAL_LICENSE_INFO
        cp ASSEMBLY_EXCEPTION $out/openjdk.ASSEMBLY_EXCEPTION
        cp src/jdk.internal.opt/share/legal/jopt-simple.md $out/jopt-simple.LICENSE.md
      '';
    in
    {
      toolchains.teavm-javac = {
        source = "https://github.com/konsoletyper/teavm-javac";
        languages = [ "java" ];
        version = config.packages.java-compiler.rev;
        branch = "master";
      };
      toolchains.teavm = {
        source = "https://github.com/konsoletyper/teavm";
        languages = [ "java" ];
        version = compiler.teavmVersion;
        tag = "*";
      };

      packages = {
        ${id} = package;
        java-compiler = compiler;
        java-grammar = config.npmTask {
          name = "java-grammar";
          files = [ (root + "/grammar.ts") ];
          script = "node languages/java/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
        java-workers = config.npmTask {
          name = "java-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/class-names.ts
            ../../languages/class-names-gen.ts
            ../../languages/ended.ts
            (root + "/junit")
            tests.shared
            files.shared
          ];
          script = ''
            ${pkgs.unzip}/bin/unzip -q -j ${compiler.deobfuscator} \
              org/teavm/backend/wasm/deobfuscator.wasm -d $TMPDIR/deobfuscator
            node languages/java/build.ts $TMPDIR/workers ${compiler} $TMPDIR/deobfuscator/deobfuscator.wasm
            for module in ${jdk}/lib/openjdk/jmods/java.*.jmod; do
              ${jdk}/bin/jmod list $module
            done > $TMPDIR/jdk-files
            node languages/class-names-gen.ts java $TMPDIR/workers/class-names.json $TMPDIR/workers/sdk.bin \
              $TMPDIR/jdk-files
          '';
          installPhase = ''
            cp -r $TMPDIR/workers $out
            cp ${javacSource}/* $out/
            cp ${sources} $out/compiler.NOTICE
            cp ${
              (import ./_source.nix { inherit pkgs; }).file {
                module = "modules/languages/_java/compiler.nix";
                parts = [
                  {
                    name = "OpenJDK's javac and the classes of its library that compiler.NOTICE lists, whose source, with the recipe and its patches, is in javac-source.tar.xz beside this file";
                    licence = "GPL-2.0-only WITH Classpath-exception-2.0";
                    inherit (compiler.jdkSource) url;
                  }
                  {
                    name = "Rhino 1.9.1, whose packages TeaVM renames to org.teavm.rhino";
                    licence = "MPL-2.0";
                    url = "https://github.com/mozilla/rhino/archive/refs/tags/Rhino1_9_1_Release.tar.gz";
                  }
                ];
              }
            } $out/java.SOURCE.txt
            ${lib.concatLines (lib.mapAttrsToList (name: file: "cp ${file} $out/${name}") notices)}
          '';
        };
      };

      checks = {
        # The kit's probe: a type error. teavm-javac offers no hover.
        "${id}-conformance" = cp.checkLanguage pkgs package {
          diagnostic.text = "void main() {\n    int n = \"one\";\n}\n";
          completion = {
            text = "void main() {\n    IO.println(Math.ma);\n}\n";
            line = 1;
            character = 22;
            label = "max";
          };
          documentContext = {
            text = "void main() {\n    IO.println(new Square(3).area());\n}\n";
            files = [
              {
                name = "Square.java";
                text = "record Square(int side) {\n    int area() { return side * side; }\n}\n";
              }
            ];
          };
        };
        "${id}-input" = config.npmTask {
          name = "java-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/java/input.check.ts ${package}";
        };
        "${id}-files" = files.check config { inherit id package; };
        "${id}-tests" = tests.check config { inherit id package; };
        "${id}-results" = config.npmTask {
          name = "java-results";
          full = true;
          files = [
            (root + "/results.check.ts")
            (root + "/missing.ts")
            (root + "/results")
          ];
          script = "node languages/java/results.check.ts ${package} ${jdk}";
        };
        "${id}-bytecode" = config.npmTask {
          name = "java-bytecode";
          full = true;
          files = [
            (root + "/bytecode.check.ts")
            (root + "/bytecode.ts")
            (root + "/examples")
            (root + "/results")
          ];
          script = ''
            mkdir $TMPDIR/program
            for program in languages/java/{examples,results}/*.java; do
              name=$(basename $program .java)
              # Not programs of one file: one that does not compile, a page's tests, and one with a file.
              case $name in type-error | *.tests | files | Backup) continue ;; esac
              mkdir -p $TMPDIR/classes/$name
              cp $program $TMPDIR/program/Main.java
              ${jdk}/bin/javac -nowarn -d $TMPDIR/classes/$name $TMPDIR/program/Main.java
              node languages/java/bytecode.check.ts ${jdk} $TMPDIR/classes/$name
            done
          '';
        };
      };
    };
}
