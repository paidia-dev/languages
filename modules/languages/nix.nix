# The Nix language package (languages/nix, docs/plan.md L44): expressions evaluated by Nix's own
# evaluator, with nixpkgs' `lib', and nil and nixfmt behind the editor.
#
#   engines.nix pkgs { id ? ; name ? ; aliases ? ; libraries ? [ ]; sources ? { }; }
#                                the package directory. `libraries' are published Nix libraries, each
#                                a source with a name (`pname', or the `repo' that `fetchFromGitHub'
#                                gives it); `sources' are the site's own, by name, a file or a
#                                directory. Each is `<name>' in an expression. One that Nix cannot
#                                parse or import stops the build.
#   packages.nix                 that, with nixpkgs' `lib' alone
#   packages.nix-evaluator-library
#                                Nix's evaluator compiled from Nix's release source by Emscripten
#                                (_nix/library.nix)
#   packages.nix-evaluator       nix.wasm and nix.js: that library under languages/nix/evaluator/main.cc,
#                                with Emscripten's glue
#   packages.nix-language-server nil.wasm: nil's analysis and handlers, for WASI, behind a small
#                                crate (languages/nix/server, _nix/nil.patch)
#   packages.nix-formatter       nixfmt.wasm: nixfmt's library by GHC's WebAssembly backend
#                                (_nix/nixfmt.nix, languages/nix/formatter)
#   packages.nix-nixpkgs-lib     what `<nixpkgs>' is: nixpkgs' `lib' at this flake's nixpkgs, without its
#                                tests; the packages and the list of maintainers say that they are
#                                not there
#   packages.nix-library-names   library-names.json: the names in that `lib' with their documentation,
#                                from its comments, for the editor (languages/nix/names.ts)
#   packages.nix-workers, packages.nix-grammar
#                                lsp.js, run.js and evaluator.js; Shiki's grammar
#   checks.nix-conformance       the conformance kit: diagnostics, hover, completion, definition,
#                                rename, every example, cancellation
#   checks.nix-native            against the native Nix of the same version (languages/nix/native.check.ts):
#                                Nix's own tests of the language, the tests of nixpkgs' `lib',
#                                derivations and packages of nixpkgs, the examples in every form
#   checks.nix-limits            what a page cannot do and how it says so, input, arguments and files, an
#                                evaluation that does not end, deep recursion, a full memory, runs of
#                                several documents, 200 runs in a row (languages/nix/limits.check.ts)
#   checks.nix-tests             a page's tests, as `lib.runTests' takes them (languages/nix/tests.check.ts, L67)
#   checks.nix-libraries         a published library and one of the site's own in one expression, and
#                                one that must not build
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   nil and nixfmt, on the document alone, and the names of `lib' from a list.
#   run   Nix's evaluator, on Run. Three outputs show one evaluation: the value, the value as JSON,
#         the derivations in it, with a graph of which needs which. A fourth shows the expression as Nix
#         parses it, while the reader types. A fifth output runs a page's tests.
# The run worker starts one more worker for each evaluation, evaluator.js: Nix holds its thread until
# it ends, only the end of a worker stops it at any point, and with it goes its memory, which this
# build of Nix does not collect.
#
# Limits: 60 seconds, and a module of at most 2 GB. Nix's own `max-call-depth' ends a recursion that is
# too deep where the browser has JavaScript Promise Integration (languages/nix/evaluator/deeper.hh).
#
# Licences: Nix is LGPL-2.1-or-later. The module also holds OpenSSL's hashes and BLAKE3 (Apache-2.0),
# Boost (BSL-1.0), nlohmann_json and toml11 (MIT), widecharwidth (CC0-1.0), <regex> of GNU's C++ library
# (GPL-3.0-or-later WITH GCC-exception-3.1), musl's C library (MIT), LLVM's C++ library (Apache-2.0
# WITH LLVM-exception) and Emscripten's runtime (MIT). nil and most crates are MIT OR Apache-2.0;
# instant is BSD-3-Clause, ICU4X Unicode-3.0. nixfmt is MPL-2.0, its libraries and GHC's are
# BSD-3-Clause, BSD-2-Clause and MIT, GMP is LGPL-3.0-or-later. nixpkgs' `lib' and the grammar are MIT.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/nix;

  # A page's tests (L67).
  tests = import ./_tests.nix;
  sources = lib.fileset.unions [
    (lib.fileset.fileFilter (
      f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix "-gen.ts" f.name
    ) root)
    ../../languages/answers.ts
    tests.shared
    ../../languages/tests.check.ts
    ../../languages/command.ts
    ../../languages/command-worker.ts
    ../../languages/ended.ts
    ../../languages/nested.ts
    ../../languages/runs.check.ts
    ../../languages/shared-run.ts
    ../../languages/show.ts
  ];
  toolchainVersion = "1.100.1";

  code = "application/vnd.playground.code+json";
  output =
    {
      id,
      title,
      kinds,
    }:
    {
      inherit id title kinds;
      timeoutMs = 60000;
      # To parse evaluates nothing.
      triggers = [ (if id == "parsed" then "change" else "run") ];
    }
    // lib.optionalAttrs (id != "parsed") {
      takes = [
        "stdin"
        "argv"
      ];
    };
  outputs = map output [
    {
      id = "run";
      title = "Value";
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
    }
    {
      id = "json";
      title = "JSON";
      kinds = [
        code
        "text/plain"
        "text/x-ansi"
      ];
    }
    {
      id = "derivations";
      title = "Derivations";
      kinds = [
        "application/vnd.playground.graph+json"
        code
        "text/plain"
        "text/x-ansi"
      ];
    }
    {
      id = "parsed";
      title = "Parsed";
      kinds = [
        code
        "text/plain"
        "text/x-ansi"
      ];
    }
  ];

  examples = [
    {
      name = "What a new compiler builds again";
      file = "rebuild";
      shows = [ "derivations" ];
    }
    {
      name = "Three machines from one description";
      file = "machines";
      shows = [ "parsed" ];
    }
    {
      name = "Is 1.10 older than 1.9?";
      file = "versions";
    }
    {
      name = "A firewall that the services open";
      file = "firewall";
    }
    {
      name = "The file of a release, from arguments";
      file = "release";
      argv = [
        "--argstr"
        "version"
        "2.4.0"
        "--arg"
        "signed"
        "true"
      ];
    }
    {
      name = "Crowded countries, from two files";
      file = "density";
      files = [
        "density-of.nix"
        "countries.json"
      ];
    }
    {
      name = "A number where a text belongs";
      file = "error";
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system})
        koka-shim
        nix-evaluator
        nix-formatter
        nix-grammar
        nix-language-server
        nix-language-server-notices
        nix-library-names
        nix-nixpkgs-lib
        nix-workers
        ;
      # Upstream's: nixpkgs adds `+<n>' for the patches that it puts on top.
      version = lib.head (lib.splitString "+" nix-evaluator.version);

      nameOf =
        library:
        library.pname or library.repo
          or (throw "engines.nix: a library of `libraries' has no `pname' or `repo': name it in `sources'");
      named = map (library: lib.nameValuePair (nameOf library) library) libraries;
      # Two of one name are an error, not the last one.
      given = lib.zipAttrsWith (
        name: all:
        if lib.length all == 1 then
          lib.head all
        else
          throw "engines.nix: two libraries have the name `${name}'"
      ) ([ { nixpkgs = nix-nixpkgs-lib; } ] ++ map (l: { ${l.name} = l.value; }) named ++ [ sources ]);

      # Each library is parsed and imported once by the native Nix, so that one that cannot be used
      # stops here, with its name and Nix's words.
      library =
        pkgs.runCommand "playground-nix-library.json"
          {
            nativeBuildInputs = [
              nix-evaluator.native
              pkgs.nodejs_26
            ];
            passthru = { inherit given; };
          }
          ''
            export HOME=$TMPDIR NIX_STATE_DIR=$TMPDIR/state
            refuse() {
              echo "The Nix library $1 cannot be used in a playground:" >&2
              cat why >&2
              exit 1
            }
            check() {
              find -L "$2" -name '*.nix' -print0 | xargs -0 -r nix-instantiate --store dummy:// --parse \
                > /dev/null 2> why || refuse "$1"
              [ -d "$2" ] && [ ! -e "$2/default.nix" ] && return
              nix-instantiate --store dummy:// --eval -E "builtins.seq (import <$1>) null" \
                > /dev/null 2> why || refuse "$1"
            }
            export NIX_PATH=${
              lib.escapeShellArg (lib.concatStringsSep ":" (lib.mapAttrsToList (n: p: "${n}=${p}") given))
            }
            ${lib.concatStrings (
              lib.mapAttrsToList (name: path: ''
                check ${lib.escapeShellArg name} ${path}
              '') (removeAttrs given [ "nixpkgs" ])
            )}
            node ${
              lib.fileset.toSource {
                root = ../../languages;
                fileset = root + "/pack.ts";
              }
            }/nix/pack.ts $out ${lib.escapeShellArgs (lib.mapAttrsToList (n: p: "${n}=${p}") given)}
          '';

      source = {
        name = "Nix";
        description = "The Nix language, evaluated in your browser by Nix's own evaluator: values, traces and errors as Nix prints them, and the store paths of derivations. nixpkgs' lib is there as <nixpkgs/lib>, without the packages. Nothing is built or fetched, and there is no Git. The arguments are those of nix-instantiate --eval. An evaluation has 60 seconds and 2 GB of memory.";
        inherit version;
        outputs = outputs ++ [ (tests.output 20000) ];
        aliases = [ ];
        extensions = [ ".nix" ];
        readsFiles = true;
        grammar = {
          scopeName = "source.nix";
          path = "nix.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "#";
            block = [
              "/*"
              "*/"
            ];
          };
          indentAfter = [
            "="
            "let"
            "then"
            "else"
          ];
          indentUnit = "  ";
          wordChars = "-'";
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
                  "nil.wasm"
                  "nixfmt.wasm"
                  "config.json"
                  # Comes when an expression first names `lib' (D189).
                  {
                    path = "library-names.json";
                    lazy = true;
                  }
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
                  "evaluator.js"
                  "nix.wasm"
                  "library.json"
                  "config.json"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples =
          map (
            e:
            {
              inherit (e) name;
              path = "examples/${e.file}.nix";
              expected =
                if e ? shows then
                  {
                    run = "examples/${e.file}.expected";
                  }
                  // lib.genAttrs ([ "json" ] ++ e.shows) (o: "examples/${e.file}.${o}.expected")
                else
                  "examples/${e.file}.expected";
            }
            // lib.optionalAttrs (e ? files) {
              files = map (path: {
                inherit path;
                source = "examples/${path}";
              }) e.files;
            }
            // lib.intersectAttrs {
              argv = null;
              status = null;
            } e
          ) examples
          ++ [ (tests.example "nix") ];
        license = "(MIT OR Apache-2.0) AND LGPL-2.1-or-later AND Apache-2.0 AND Apache-2.0 WITH LLVM-exception AND GPL-3.0-or-later WITH GCC-exception-3.1 AND BSL-1.0 AND MIT AND CC0-1.0 AND BSD-3-Clause AND BSD-2-Clause AND Unicode-3.0 AND MPL-2.0 AND LGPL-3.0-or-later";
      };
      src = pkgs.runCommand "playground-nix-files" { } ''
        mkdir -p $out/examples
        cp ${nix-workers}/{lsp,run,evaluator}.js $out/
        cp ${nix-evaluator}/{nix.wasm,*.LICENSE} $out/
        cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE
        cp ${nix-language-server}/{nil.wasm,*.LICENSE} ${nix-language-server-notices}/* $out/
        cp ${nix-formatter}/{nixfmt.wasm,*.LICENSE} ${nix-formatter.licences}/* $out/
        cp ${koka-shim}/LICENSE-MIT $out/browser_wasi_shim.LICENSE
        cp ${nix-grammar}/nix.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "nix" ])} $out/nix.tmLanguage.LICENSE
        cp ${inputs.nixpkgs}/COPYING $out/nixpkgs-lib.LICENSE
        cp ${library} $out/library.json
        cp ${nix-library-names} $out/library-names.json
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit version; })} $out/config.json
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/nix.nix";
            parts = [
              {
                name = "Nix ${version}";
                licence = "LGPL-2.1-or-later";
                url = "https://github.com/NixOS/nix/tree/${version}";
              }
              {
                package = pkgs.nixfmt;
                licence = "MPL-2.0";
              }
              {
                name = "GMP 6.3.0";
                licence = "LGPL-3.0-or-later";
                url = "https://gmplib.org/download/gmp/gmp-6.3.0.tar.xz";
              }
            ];
            changes = [
              ./_nix/libcxx.patch
              ./_nix/no-coroutines.patch
              ./_nix/deeper.patch
            ];
          }
        } $out/nix.SOURCE.txt
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "nix";
      inherit src source;
    }
    // {
      inherit library;
    };
in
{
  flake.engines.nix = cp.mkEngine "nix" mkPackage;

  perSystem =
    { config, pkgs, ... }:
    let
      # What the evaluator is built from, and what it is compared with.
      native = pkgs.nixVersions.latest;
      nil = pkgs.nil.src;
      package = mkPackage pkgs { };

      rustBin = inputs.rust-overlay.lib.mkRustBin { } pkgs;
      toolchain = rustBin.stable.${toolchainVersion}.minimal.override { targets = [ "wasm32-wasip1" ]; };
      craneLib = (inputs.crane.mkLib pkgs).overrideToolchain toolchain;
      # From the repository's lock file alone: a source that is a derivation would be read at
      # evaluation time.
      cargoVendorDir = craneLib.vendorCargoDeps { cargoLock = root + "/server/Cargo.lock"; };
    in
    {
      toolchains.nix = {
        source = "https://github.com/NixOS/nix";
        tag = "*";
      };

      packages = {
        nix-evaluator-library = import ./_nix/library.nix {
          inherit pkgs;
          nix = native;
        };

        nix-evaluator =
          let
            library = config.packages.nix-evaluator-library;
            system = "${pkgs.emscripten}/share/emscripten";
          in
          pkgs.runCommand "nix-wasm-${native.version}"
            {
              nativeBuildInputs = [ pkgs.emscripten ];
              allowedReferences = [ ];
              passthru = { inherit native; };
              inherit (native) version;
            }
            ''
              # Emscripten builds its C library into a cache on first use.
              export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
              mkdir -p $out
              # -sJSPI: JavaScript Promise Integration, which gives an evaluation new stacks (deeper.hh);
              # without it an evaluation has the engine's one. MAXIMUM_MEMORY: 2 GB. STACK_SIZE: 64 MB,
              # which 10000 nested calls of Nix, its own limit, do not fill.
              cp ${root + "/evaluator"}/{main,standins}.cc .
              em++ -O2 $(cat ${library}/flags) main.cc standins.cc ${library}/objects/*.o ${library}/libnix.a \
                -sJSPI -sJSPI_EXPORTS=pg_continue,main -sMODULARIZE -sENVIRONMENT=worker \
                -sFORCE_FILESYSTEM -sEXPORTED_RUNTIME_METHODS=FS,callMain,ENV -sEXPORTED_FUNCTIONS=_main \
                -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=67108864 \
                -sINITIAL_MEMORY=134217728 -o $out/nix.js
              cp ${library}/licences/* $out/
              cp ${system}/system/lib/libcxx/LICENSE.TXT $out/libcxx.LICENSE
              cp ${system}/LICENSE $out/emscripten.LICENSE
            '';

        nix-language-server = craneLib.mkCargoDerivation {
          pname = "nil-wasm";
          inherit (pkgs.nil) version;
          # The crate beside nil's source, as Cargo.toml's paths expect.
          src = pkgs.runCommand "nil-wasm-source" { } ''
            mkdir $out
            cp -r ${nil} $out/nil
            chmod -R u+w $out/nil
            patch -p1 -d $out/nil < ${./_nix/nil.patch}
            cp -r ${root + "/server"} $out/server
          '';
          inherit cargoVendorDir;
          cargoArtifacts = null;
          strictDeps = true;
          doCheck = false;
          CARGO_BUILD_TARGET = "wasm32-wasip1";
          CARGO_BUILD_RUSTFLAGS = cp.rustRemapFlags { inherit toolchain cargoVendorDir; };
          CARGO_TARGET_DIR = "target";
          nativeBuildInputs = [
            # nil asks it for the builtins and their documentation.
            native
          ];
          buildPhaseCargoCommand = ''
            export HOME=$TMPDIR NIX_STATE_DIR=$TMPDIR/state
            cargoWithProfile build --lib --locked --manifest-path server/Cargo.toml
          '';
          doInstallCargoArtifacts = false;
          installPhaseCommand = ''
            mkdir $out
            cp target/wasm32-wasip1/release/nix_playground.wasm $out/nil.wasm
            cp ${nil}/LICENSE-MIT $out/nil.LICENSE
          '';
        };

        nix-formatter = import ./_nix/nixfmt.nix { inherit inputs lib pkgs; };

        nix-language-server-notices = import ./_crates/notices.nix { inherit pkgs; } {
          name = "nil";
          inherit toolchain;
          program = config.packages.nix-language-server;
          manifest = "server/Cargo.toml";
          target = "wasm32-wasip1";
        };

        nix-nixpkgs-lib = pkgs.runCommand "nixpkgs-lib" { } ''
          mkdir -p $out/maintainers
          cp -r ${inputs.nixpkgs}/lib $out/lib
          chmod -R u+w $out/lib
          find $out/lib \( -name tests -o -name '*.md' \) -prune -exec rm -r {} +
          # `lib.version'.
          for file in .version .version-suffix .git-revision; do
            if [ -e ${inputs.nixpkgs}/$file ]; then cp ${inputs.nixpkgs}/$file $out/; fi
          done
          absent() {
            echo "throw \"$2\"" > $out/$1
          }
          absent default.nix "a page has no nixpkgs packages: of nixpkgs it has the library, import <nixpkgs/lib>"
          absent maintainers/maintainer-list.nix "a page has nixpkgs' library without the list of maintainers"
          absent maintainers/computed-team-list.nix "a page has nixpkgs' library without the list of teams"
        '';

        nix-library-names =
          pkgs.runCommand "nix-library-names.json"
            {
              nativeBuildInputs = [
                native
                pkgs.nodejs_26
              ];
            }
            ''
              export HOME=$TMPDIR NIX_STATE_DIR=$TMPDIR/state NIX_PATH=nixpkgs=${config.packages.nix-nixpkgs-lib}
              # The names that `lib' has only to warn of them do so here.
              nix-instantiate --store dummy:// --eval --strict --json ${root + "/names.nix"} > names.json 2> warnings \
                || { cat warnings >&2; exit 1; }
              nix __dump-language > language.json
              node ${
                lib.fileset.toSource {
                  inherit root;
                  fileset = lib.fileset.unions [
                    (root + "/names.ts")
                    (root + "/names-gen.ts")
                  ];
                }
              }/names-gen.ts names.json language.json $out
            '';

        nix-workers = config.npmTask {
          name = "nix-workers";
          files = [ sources ];
          script = "node languages/nix/build.ts $TMPDIR/workers ${config.packages.nix-evaluator}/nix.js ${config.packages.koka-shim}/dist/index.js";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        nix-grammar = config.npmTask {
          name = "nix-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/nix/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        nix = package;
      };

      checks = {
        nix-conformance = cp.checkLanguage pkgs package {
          invalid.text = "{ a = 1; b = }\n";
          diagnostic.text = "let one = 1; in two\n";
          hover = {
            text = "import <nixpkgs/lib>\n";
            line = 0;
            character = 2;
            contains = "(https://nix.dev/manual/nix/latest/language/string-interpolation.html#";
          };
          completion = {
            text = "with import <nixpkgs/lib>; mapA\n";
            line = 0;
            character = 31;
            label = "mapAttrs";
          };
          definition = {
            text = "let\n  double = x: x * 2;\nin\ndouble 4\n";
            line = 3;
            character = 2;
            target = {
              line = 1;
              character = 2;
            };
          };
        };

        nix-native = config.npmTask {
          name = "nix-native";
          full = true;
          files = [
            sources
            (root + "/corpus")
          ];
          script = "node languages/nix/native.check.ts ${package} ${config.packages.nix-evaluator} ${native} ${native.src}/tests/functional/lang ${inputs.nixpkgs}";
        };
        nix-limits = config.npmTask {
          name = "nix-limits";
          full = true;
          files = [ sources ];
          script = "node languages/nix/limits.check.ts ${package}";
        };
        nix-tests = tests.check config {
          id = "nix";
          inherit package;
        };
        nix-libraries =
          let
            site = mkPackage pkgs {
              libraries = [
                (pkgs.fetchFromGitHub {
                  owner = "numtide";
                  repo = "flake-utils";
                  rev = "11707dc2f618dd54ca8739b309ec4fc024de578b";
                  hash = "sha256-l0KFg5HjrsfsO/JpG+r7fRrqm12kzFHyUHqHCVpMMbI=";
                })
              ];
              sources.greetings = root + "/libraries/greetings";
            };
            refused = mkPackage pkgs {
              sources.broken = pkgs.writeTextDir "default.nix" "{ broken = 1 + ; }\n";
            };
            broken = pkgs.testers.testBuildFailure refused.library;
          in
          config.npmTask {
            name = "nix-libraries";
            full = true;
            files = [ sources ];
            script = ''
              node languages/nix/libraries.check.ts ${site}
              grep -F 'The Nix library broken cannot be used in a playground' ${broken}/testBuildFailure.log
              grep -F "error: syntax error, unexpected ';'" ${broken}/testBuildFailure.log
            '';
            # For the binary cache (modules/dev/cache.nix).
            passthru.sites = [
              site
              refused
            ];
          };
      };
    };
}
