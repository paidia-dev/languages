# The Scala 3 language package (languages/scala; docs/plan.md L30): the Scala 3
# compiler itself in the browser, on EPFL's fork that cross-compiles it with
# Scala.js to WebAssembly. Diagnostics as the reader types, and Run: the program
# is compiled and linked to JavaScript in the browser, then imported.
#
#   engines.scala pkgs { id ? ; name ? ; aliases ? ; libraries ? ; sources ? }
#                             the package directory built by `lib.mkLanguage'
#   packages.scala            that
#   packages.scala-compiler   the fork's browser bundle (the npm package
#                             `scala3-compiler-sjs-browser' as staged), built
#                             from its source the way the fork builds it:
#                             `sbt scala3-compiler-sjs/packageBrowserBundle'
#   packages.scala-memory-fs  its file system alone, which the build of libraries reads:
#                             a site with libraries downloads this, not the bundle
#   packages.scala-workers    lsp.js, run.js, the compiler's module and its
#                             files with their licences (languages/scala/build.ts),
#                             the class path repacked and trimmed
#                             (languages/scala/classpath.ts), the IR repacked
#   packages.scala-grammar    Shiki's Scala grammar (vscode-scala-syntax) with
#                             its licence
#   checks.scala-conformance  the conformance kit: a type error, every example,
#                             cancellation
#   checks.scala-run          programs one after the other: their streams, arguments,
#                             exceptions, and what of Java is not here
#                             (languages/scala/run.check.ts)
#   checks.scala-libraries    `fansi' and a package of the site's own in the run and
#                             the editor, a missing import's message, and what
#                             stops the build (./_libraries-check.nix)
#
# `engines.scala pkgs { libraries = [ … ]; sources = { mine = ./mine; }; }' adds
# libraries (./_libraries.nix; docs/plan.md L62). A library is
# `{ dep = "com.lihaoyi::fansi::0.5.1"; hash = "sha256-…"; }', the words of Scala's
# build tools: _scala/published.nix has Coursier fetch it from Maven Central, for
# Scala 3 and Scala.js 1, with what it needs. Or it is a jar, or a directory of
# jars. languages/scala/libraries.ts makes two files of each jar: the types, which
# both workers' compilers read, and the Scala.js code, which a run links. A source
# is a file or a directory of Scala: its text is compiled with each program, as the
# compiler of a page writes no TASTy; the build compiles it once, to see that it
# does. A library's macros do not run: the compiler would first link itself anew
# with them, for most of a minute, and lacks parts of Java that they use.
#
# Two workers (the framework's docs/protocol.md §3), each running the fork's own
# worker (BrowserIDEWorker, inside the compiler's module) behind a small bridge
# (languages/scala/compiler.ts):
#   lsp   `compile': the compiler's errors and warnings, with their ranges. The
#         fork offers no hover, so it is not served, and no completion: that has the names of
#         classes and what follows one (`List.'), from a list made in the build
#         (languages/class-names-gen.ts).
#   run   `run': compile, find the entry point, link with Scala.js to an ES
#         module, import it from a blob: URL; what it prints, or the
#         diagnostics, or the exception with its line. The arguments are `main's; there is no
#         standard input.
# Both need WebAssembly 3.0 (GC, exnref, tail calls), JSPI and the `js-string' builtins (the
# fork's loader has no fallback), the variant's probes; a browser without one gets the
# framework's notice. The policy is `wasm'.
#
# The build. The fork's branch `js-3.9.0-RC3', its newest (Scala 3.9.0-RC3, with
# Scala.js 1.22.0), from GitHub by commit; the build reads the commit with JGit,
# so the source gets a repository of one commit. sbt (zaninime/sbt-derivation,
# as Effekt's): a fixed-output derivation of what sbt resolves (`depsHash'),
# then the build offline: Scala 2.13's library, the compiler with Scala 3.8.4,
# the libraries with that compiler, the compiler again for Scala.js, and its
# link to WebAssembly with the full optimizer: about 5 minutes, with 12 GB of
# heap (`SBT_OPTS'). `RELEASEBUILD' makes the version 3.9.0-RC3, not a
# snapshot. `rt.jar' is java.base of the JDK the build runs on (OpenJDK 21), the
# class path's Java part. One patch (_scala/run.patch), of how the fork's worker runs a
# program: what it prints comes on its own stream as it is printed, also through
# `System.out'; the program gets arguments; an exception comes with its stack and the
# source map; what the linker misses comes by name. A program is linked from nothing, without
# Scala.js's optimizer and with all of Java's checks (docs/plan.md L83).
#
# To move to a newer branch or release of the fork: change `fork' with both
# hashes as `lib.fakeHash', build `.#scala-compiler.dependencies' and then
# `.#scala-compiler', taking each hash the error names, update the examples'
# expected output, and run `nix flake check'.
#
# Licences, each shipped beside the files: the fork (the Scala 3 compiler),
# Scala's and Scala.js's libraries and Scala.js's linker are Apache-2.0; the
# compiler links scala-asm (BSD-3-Clause); rt.jar is OpenJDK's (GPL-2.0-only
# WITH Classpath-exception-2.0, its legal files beside it); JSZip is MIT OR
# GPL-3.0-or-later, taken as MIT, and bundles pako (MIT, its zlib port Zlib);
# the grammar is MIT.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  id = "scala";
  root = ../../languages/scala;

  # The newest branch of EPFL's fork, univalence-xyz/scala3-on-wasm: Scala
  # 3.9.0-RC3 with the compiler cross-compiled by Scala.js (L30).
  fork = {
    version = "3.9.0-RC3";
    rev = "7d910c6f855d718b562c9e6c0e5769db531066c2";
    hash = "sha256-YANXlG+K7CrSTKbAqbfGIgK0z1rAa1XyViRVnFeGDNM=";
    depsHash = "sha256-FFRWBtw+34Fyn1B7REoPW2x2iDw+Yec8LiGMPl0mWn4=";
  };
  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [ "argv" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 180000;
    }
  ];

  examples = [
    {
      name = "A knight on every square";
      file = "knight";
    }
    {
      name = "What a hand of poker is worth";
      file = "poker";
    }
    {
      name = "Two rankings of the Olympic games";
      file = "givens";
    }
    {
      name = "A number that may be missing, a type error";
      file = "type-error";
      status = "error";
    }
  ];

  # The compiler's files, which both workers read; the run's also the libraries' IR. The
  # compiler's own IR is what a quoted macro is linked with: the page fetches it when the compiler
  # asks for it (D189), which a program without one never does.
  compilerFiles = [
    "scala-compiler.js"
    "scala-compiler.wasm"
    "scala-compiler.json"
    {
      path = "scala-compiler-ir.zip";
      lazy = true;
    }
    "rt.jar"
    "scala-library.jar"
    "scalajs-library.jar"
  ];

  # The fork's module is Wasm 3.0 (GC, exnref, tail calls) and awaits on JSPI.
  probes = [
    "gc"
    "exnref"
    "tail-calls"
    "jspi"
    "js-string"
  ];

  # `libraries': what Maven Central has for Scala.js, by the words of Scala's
  # build tools, or jars; `sources': files and directories of Scala.
  mkPackage =
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) scala-grammar scala-memory-fs scala-workers;
      added = import ./_libraries.nix { inherit lib pkgs; } {
        language = id;
        inherit libraries sources;
        kind = "`{ dep = \"org::name::version\"; hash = …; }', or a jar or a directory of jars";
        describe = import ./_scala/published.nix { inherit lib pkgs; };
        scripts = map (f: root + "/${f}") [
          "compiler.ts"
          "jar.ts"
          "libraries.ts"
          "zip.ts"
        ];
        arguments = [ "${scala-workers}" ];
        # The compiler's file system, by the name that compiler.ts imports it.
        setup = ''
          mkdir -p node_modules/scala3-compiler-sjs-browser
          cp ${scala-memory-fs}/memory-fs.js node_modules/scala3-compiler-sjs-browser/
        '';
      };
      # A published library's files, and the text of a source.
      libraryFiles =
        ends: added.files (lib.optionals (libraries != [ ]) ends ++ lib.optional (sources != { }) ".json");
      source = {
        name = "Scala";
        description = "Scala 3, compiled in your browser by the Scala 3 compiler itself (EPFL's WebAssembly build): its errors and warnings as you type. The program is linked by Scala.js and runs there too, without standard input and with the part of Java's library that Scala.js has: java.time is missing, for one. It takes about 1.5 GB of memory, too much for most phones. Safari cannot run it yet: it is far too slow there.";
        aliases = [ ];
        extensions = [
          ".scala"
          ".sc"
        ];
        inherit outputs;
        version = fork.version;
        grammar = {
          scopeName = "source.scala";
          path = "scala.tmLanguage.json";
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
          indentAfter = [
            ":"
            "="
            "=>"
            "then"
            "else"
            "do"
            "try"
            "catch"
            "finally"
            "match"
            "yield"
            "with"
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
                  # Comes with the first completion (D189).
                  {
                    path = "class-names.json";
                    lazy = true;
                  }
                ]
                ++ compilerFiles
                ++ libraryFiles [ ".jar" ];
                inherit probes;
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
                  "scala-runtime-ir.zip"
                ]
                ++ compilerFiles
                ++ libraryFiles [
                  ".jar"
                  "-ir.zip"
                ];
                inherit probes;
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.scala";
            expected = "examples/${e.file}.expected";
          }
          // lib.optionalAttrs (e ? status) { inherit (e) status; }
        ) examples;
        # The package's own code; the fork, Scala and Scala.js (Apache-2.0); the
        # compiler's ASM (BSD-3-Clause); OpenJDK's java.base as `rt.jar' (GPL-2.0
        # with the Classpath exception, with Unicode's data); JSZip and the
        # grammar (MIT); pako inside JSZip (MIT and Zlib).
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND BSD-3-Clause AND GPL-2.0-only WITH Classpath-exception-2.0 AND Unicode-3.0 AND MIT AND Zlib";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp -r ${scala-workers}/. $out/
        cp ${scala-grammar}/scala.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "scala" ])} $out/scala.tmLanguage.LICENSE
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/scala.nix";
            parts = [
              {
                package = pkgs.jdk21_headless;
                licence = "GPL-2.0-only WITH Classpath-exception-2.0";
              }
              {
                name = "Scala ${fork.version}, its fork that runs on WebAssembly";
                licence = "Apache-2.0";
                url = "https://github.com/univalence-xyz/scala3-on-wasm/tree/${fork.rev}";
              }
            ];
          }
        } $out/scala.SOURCE.txt
        cp ${root}/examples/* $out/examples/
        cp -r ${added.built}/. $out/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; } // { libraries = added.built; };
in
{
  flake.engines.${id} = cp.mkEngine id mkPackage;

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs { };

      # The browser tests' package with libraries (`e2ePackages'), and scala-libraries' subject.
      withLibraries = self.engines.${id} pkgs {
        id = "scala-libraries";
        name = "Scala with fansi";
        libraries = [
          {
            dep = "com.lihaoyi::fansi::0.5.1";
            hash = "sha256-cuxJHCbwYy5LXtUJk5L9Hpb++SooVTe23in70PXglgA=";
          }
        ];
        sources.greeting = root + "/fixtures/greeting";
      };
      jdk = pkgs.jdk21_headless;
      sbt = pkgs.sbt.override { jre = jdk; };
      fetched = pkgs.fetchFromGitHub {
        owner = "univalence-xyz";
        repo = "scala3-on-wasm";
        inherit (fork) rev hash;
      };
      # The build reads the commit (VersionUtil, with JGit) when it loads: a
      # repository of one commit, dated as the fork's. One patch: the program's
      # uncaught exception ends its run with what it printed and the exception's
      # text (`run-result` with `exception'), where the fork drops the output.
      src = pkgs.runCommand "scala3-on-wasm-${fork.version}-src" { nativeBuildInputs = [ pkgs.git ]; } ''
        cp -r ${fetched} $out
        chmod -R u+w $out
        cd $out
        patch -p1 < ${./_scala/run.patch}
        export HOME=$TMPDIR GIT_AUTHOR_DATE=2026-07-17T10:34:29Z GIT_COMMITTER_DATE=2026-07-17T10:34:29Z
        git init -q -b main
        git add -A
        git -c user.name=build -c user.email=build@localhost commit -q -m ${fork.rev}
      '';
      # The fork's one npm dependency, JSZip (MIT OR GPL-3.0-or-later, taken as MIT), as
      # its lock pins it: the bundle vendors `dist/jszip.js', which needs nothing else.
      jszip = pkgs.fetchurl {
        url = "https://registry.npmjs.org/jszip/-/jszip-3.10.1.tgz";
        hash = "sha512-xXDvecyTpGLrqFrvkrUSoxxfJI5AH7U8zxxtVclpsUtMCq4JQ290LY8AW5c7Ggnr/Y/oK+bQMbqK2qmtk3pN4g==";
      };
      # The notices of what the compiler and JSZip bundle, which the fork's
      # bundle does not carry: Scala.js (the linker, its library), scala-asm
      # (BSD-3-Clause, in the compiler), pako (MIT, its zlib port Zlib; the
      # version JSZip 3.10.1 bundles).
      notices = {
        scalajs = import ./_scala/scalajs-notices.nix { inherit pkgs; };
        asm = pkgs.fetchurl {
          url = "https://raw.githubusercontent.com/scala/scala-asm/v9.9.0-scala-1/LICENSE.txt";
          hash = "sha256-KTtq83Hu4osP8W8DNOoZ4go9VSIUP6pLlbNGhVUHh5o=";
        };
        pako = pkgs.fetchurl {
          url = "https://registry.npmjs.org/pako/-/pako-1.0.11.tgz";
          hash = "sha256-DUAo3ANSp0DDDL/XcpF/J0SYbUK/oLBux2Qr/+etOUE=";
        };
      };
      env = {
        RELEASEBUILD = "yes";
        LANG = "C.UTF-8";
        LC_ALL = "C.UTF-8";
        SBT_OPTS = "-Xmx12g -Xss16m -Dsbt.server.forcestart=false -Dsbt.supershell=false -Dsbt.color=false";
      };
      # What sbt resolves, by project: the projects built with a published compiler
      # (Scala 2.13's for `scala2-library', 3.8.4 for the rest), then those built
      # with the compiler built here.
      projects = {
        reference = [
          "scala2-library"
          "tasty-core-nonbootstrapped"
          "scala-library-nonbootstrapped"
          "scala3-library-nonbootstrapped"
          "scala3-compiler-nonbootstrapped"
          "scala3-sbt-bridge-nonbootstrapped"
        ];
        bootstrapped = [
          "scala-library-bootstrapped"
          "scala3-library-bootstrapped"
          "scala-library-sjs"
          "scala3-library-sjs"
          "scala3-interfaces-sjs"
          "tasty-core-bootstrapped"
          "scala3-compiler-sjs"
          "sjsCompilerBrowserIDEExampleMacros"
        ];
      };
      warmup = lib.concatMapStringsSep " " (t: "'${t}'") (
        map (p: "${p}/update") ([ "scala3-interfaces" ] ++ projects.reference ++ projects.bootstrapped)
        ++ map (p: "${p}/scalaInstance") projects.reference
        ++ map (p: "${p}/scalaCompilerBridgeBinaryJar") projects.reference
        ++ [
          # Scala 2.13's library: its sources, and Scala.js's patched build of it.
          "scala2-library/Compile/sources"
          "scala-library-sjs/scala2LibraryClasspath"
          "scala3-compiler-nonbootstrapped/updateClassifiers"
          "scala3-compiler-sjs/updateClassifiers"
          "scala3-compiler-sjs/scalaJSLinkerImpl"
        ]
      );
      compiler = import inputs.sbt-derivation (
        env
        // {
          inherit pkgs src;
          pname = "scala-compiler";
          inherit (fork) version;
          overrides = { inherit sbt; };
          depsSha256 = fork.depsHash;
          depsArchivalStrategy = "tar+zstd";
          depsWarmupCommand = "sbt ${warmup}";
          overrideDepsAttrs = _: _: env;
          nativeBuildInputs = [ config.nodejs ];
          buildPhase = ''
            runHook preBuild
            export HOME=$TMPDIR
            mkdir -p compiler/node_modules/jszip
            tar xzf ${jszip} --strip-components=1 -C compiler/node_modules/jszip
            sbt scala3-compiler-sjs/packageBrowserBundle
            runHook postBuild
          '';
          installPhase = ''
            runHook preInstall
            cp -r compiler/target/scala3-compiler-sjs/browser-bundle/package $out
            runHook postInstall
          '';
        }
      );
    in
    {
      toolchains.scala = {
        source = "https://github.com/scala/scala3";
        tag = "*";
      };
      # What of Scala can be taken here: the fork has a branch for each release that it has moved to, and
      # no tags of its own.
      toolchains.scala3-on-wasm = {
        source = "https://github.com/univalence-xyz/scala3-on-wasm";
        languages = [ "scala" ];
        tag = "refs/heads/js-*";
      };

      e2ePackages = [ withLibraries ];

      packages = {
        ${id} = package;
        scala-compiler = compiler;
        scala-memory-fs = pkgs.runCommand "scala-memory-fs" { } ''
          install -Dm644 ${compiler}/memory-fs.js $out/memory-fs.js
        '';
        scala-grammar = config.npmTask {
          name = "scala-grammar";
          files = [ (root + "/grammar.ts") ];
          script = "node languages/scala/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
        scala-workers = config.npmTask {
          name = "scala-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/class-names.ts
            ../../languages/class-names-gen.ts
            ../../languages/ended.ts
            ../../languages/java/bytecode.ts
            ../../languages/libraries.ts
          ];
          # The class path's jars and the IR repacked without compression
          # (docs/plan.md L95), and the jars trimmed to what a program compiles
          # against: rt.jar to `java/', `javax/' and the classes their signatures
          # name (languages/scala/classpath.ts; Scala.js links no other package of
          # the JDK); the Scala library without its Scala.js IR, which a run links
          # from `scala-runtime-ir.zip'.
          script = ''
            mkdir $TMPDIR/workers
            node languages/scala/build.ts $TMPDIR/workers ${compiler} ${fork.rev}
            unpack() {
              local jar=$TMPDIR/workers/$1
              shift
              ${pkgs.unzip}/bin/unzip -q "$jar" "$@" -d "$TMPDIR/jar"
              rm "$jar"
            }
            pack() {
              find $TMPDIR/jar -exec touch -h -d '1980-01-01 00:00:00' {} +
              (cd $TMPDIR/jar && find . -type f | sed 's|^\./||' | LC_ALL=C sort |
                TZ=UTC ${pkgs.zip}/bin/zip -q -0 -X -D "$TMPDIR/workers/$1" -@)
              rm -r $TMPDIR/jar
            }
            unpack rt.jar '*.class'
            node languages/scala/classpath.ts $TMPDIR/jar java/ javax/
            pack rt.jar
            unpack scala-library.jar -x '*.sjsir'
            pack scala-library.jar
            unpack scalajs-library.jar
            pack scalajs-library.jar
            unpack scala-runtime-ir.zip
            pack scala-runtime-ir.zip
            unpack scala-compiler-ir.zip
            pack scala-compiler-ir.zip
            (
              cd $TMPDIR/workers
              node $OLDPWD/languages/class-names-gen.ts scala class-names.json \
                scala-runtime-ir.zip rt.jar scala-library.jar
            )
          '';
          installPhase = ''
            cp -r $TMPDIR/workers $out
            cp ${fetched}/LICENSE $out/scala.LICENSE
            cp ${fetched}/NOTICE.md $out/scala.NOTICE.md
            cp ${notices.scalajs.license} $out/scalajs.LICENSE
            cp ${notices.scalajs.notice} $out/scalajs.NOTICE
            cp ${notices.asm} $out/asm.LICENSE
            mkdir $out/rt.jar.legal
            cp ${jdk}/lib/openjdk/legal/java.base/* $out/rt.jar.legal/
            tar xzf ${jszip} package/LICENSE.markdown -O > $out/jszip.LICENSE.md
            {
              tar xzf ${notices.pako} package/LICENSE -O
              echo
              echo "The zlib port (lib/zlib):"
              echo
              tar xzf ${notices.pako} package/lib/zlib/deflate.js -O | sed -n '3,20s|^// \{0,1\}||p'
            } > $out/pako.LICENSE
          '';
        };
      };

      checks = {
        # The kit's probe: a type error. The fork offers no hover.
        "${id}-conformance" = cp.checkLanguage pkgs package {
          diagnostic.text = "@main def main(): Unit =\n  val n: Int = \"one\"\n  println(n)\n";
          completion = {
            text = "@main def main(): Unit =\n  println(Math.ma)\n";
            line = 1;
            character = 17;
            label = "max";
          };
        };
        "${id}-run" = config.npmTask {
          name = "scala-run";
          full = true;
          files = [ (root + "/run.check.ts") ];
          script = "node languages/scala/run.check.ts ${package}";
        };
        "${id}-libraries" = import ./_libraries-check.nix { inherit config lib pkgs; } {
          language = id;
          package = withLibraries;
          program = ''
            import fansi.Color
            import greeting.polite.{greet, Tone}

            @main def main(): Unit =
              val shown = Color.Red(greet("Ada", Tone.Warm))
              println(s"''${shown.length}: ''${shown.plainText}")
          '';
          prints = "16: Dear Ada, hello!\n";
          # The fork offers no hover, and the list of names is of Scala's own library.
          hover = { };
          completion = { };
          missing = {
            program = "import fansy.Color\n\n@main def main(): Unit = println(Color.Red(\"a\"))\n";
            message = "This playground has fansi, sourcecode, greeting.polite, besides Scala's own.";
          };
          refused = [
            {
              package = self.engines.${id} pkgs { sources.broken = root + "/fixtures/Broken.scala"; };
              message = "broken: broken.scala:4: Found:    (\"three\" : String)";
            }
          ];
        };
      };
    };
}
