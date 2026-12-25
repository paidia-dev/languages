# The Idris 2 language package (languages/idris2, docs/plan.md L58): the Idris 2 compiler and
# its language server on Chez Scheme, the backend Idris uses by default, in WebAssembly.
#
#   engines.idris2 pkgs { id ? ; name ? ; aliases ? ; libraries ? [ "contrib" "linear" ]; sources ? { }; }
#       The package directory built by `lib.mkLanguage'. `libraries' are the published packages a
#       document can import from, beside `prelude' and `base': one of Idris's own distribution by
#       its name, any other as nixpkgs builds it (`(idris2Packages.buildIdris { … }).library { }').
#       What a library depends on comes with it; one that depends on what is not there, or that has
#       a C part, stops the build. `sources' is the site's own code: a name to a file, the module of
#       that name (`{ "My.Lib" = ./Lib.idr; }'), or to a directory, whose modules are named by their
#       paths below it (`{ My = ./My; }': `My.A' from `./My/A.idr') (_module-sources.nix). They
#       are compiled when the package is built; one the compiler rejects, or that a library has too,
#       stops the build. An example that imports from a library is in the engines that have it.
#   packages.idris2
#       That with no arguments.
#   packages.idris2-chez
#       The compiler with idris2-lsp and languages/idris2/server, and Chez Scheme to run it and
#       the reader's programs (_idris2/chez.nix).
#   packages.idris2-workers
#       lsp.js and run.js, the two workers, and program.js, a part of the worker that runs the
#       reader's program.
#   checks.idris2-conformance
#       The conformance kit: a diagnostic, hover and completion, every example.
#   checks.idris2-behaviour
#       What the kit does not ask (languages/idris2/behaviour.check.ts): input, crashes, holes,
#       hidden lines, what a page cannot do, two documents at once, the editor's answers.
#   checks.idris2-native
#       Each program of languages/idris2/native prints on the page what native Idris 2 prints.
#   checks.idris2-libraries
#       An engine with published libraries that need others, and with `sources': a run and the
#       editor know them. A library with a C part, or without what it needs, does not build.
#
# Pinned: Idris 2 0.8.0, the newest release, with the idris2-lsp, the LSP-lib and the Chez Scheme
# nixpkgs builds with it: all from nixpkgs, none of them patched but Chez's kernel. A module that
# nixpkgs' Idris compiled is one the page's compiler reads.
#
# The compiler needs no thread, no network and no `eval': the policy is `wasm'. An output may take 60 s,
# as the compiler runs in each before the program.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/idris2;
  source = lib.importJSON (root + "/source.json");

  mkIdris2Engine =
    pkgs:
    {
      libraries ? [
        "contrib"
        "linear"
      ],
      sources ? { },
    }:
    assert source.version == pkgs.idris2.version;
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) idris2-chez idris2-workers;

      # Idris's own distribution, for what is named and for what a library depends on.
      distributed = pkgs.idris2.prelude;
      unknown = lib.subtractLists (map (p: p.pname) distributed) (lib.filter lib.isString libraries);
      others = lib.unique (
        lib.concatMap (l: [ l ] ++ l.propagatedIdrisLibraries) (lib.filter lib.isDerivation libraries)
      );
      names = lib.filter lib.isString libraries ++ map (l: l.pname) others;

      modules = lib.mapAttrs' (name: lib.nameValuePair (lib.replaceStrings [ "." ] [ "/" ] name)) (
        import ./_module-sources.nix { inherit lib; } "idr" sources
      );
      ownModules =
        (pkgs.idris2Packages.buildIdris {
          ipkgName = "sources";
          version = "0";
          src = pkgs.runCommand "idris2-sources" { } ''
            mkdir $out
            ${lib.concatStrings (
              lib.mapAttrsToList (name: file: ''
                install -Dm644 ${file} $out/${lib.escapeShellArg name}.idr
              '') modules
            )}
            cat > $out/sources.ipkg <<'EOF'
            package sources
            ${lib.optionalString (names != [ ]) "depends = ${lib.concatStringsSep ", " names}"}
            modules = ${
              lib.concatMapStringsSep ", " (lib.replaceStrings [ "/" ] [ "." ]) (lib.attrNames modules)
            }
            EOF
          '';
          idrisLibraries = others;
        }).library
          { };
      withSources = modules != { };

      # The library an example imports from, where it is another than `prelude' or `base'.
      imports."examples/door.idr" = "linear";
      examples = lib.partition (
        { path, ... }: lib.elem (imports.${path} or "base") ([ "base" ] ++ names)
      ) source.examples;

      src =
        pkgs.runCommand "idris2-package-src"
          {
            nativeBuildInputs = [ pkgs.nodejs_24 ];
            packages = lib.concatStringsSep "," (names ++ lib.optional withSources "sources");
          }
          ''
            mkdir -p $out/examples support/idris2-${source.version}/support
            cp -r ${pkgs.idris2.unwrapped.src}/support/{chez,js} support/idris2-${source.version}/support/
            node ${root + "/pack.ts"} $out "$packages" support ${
              toString (distributed ++ map (l: "${l}/lib") (others ++ lib.optional withSources ownModules))
            }
            cp ${idris2-chez}/* ${idris2-workers}/{lsp,run,program}.js $out/
            cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/LICENSE.musl
            cp ${root + "/idris2.tmLanguage.json"} $out/idris2.tmLanguage.json
            cp ${root + "/LICENSES.md"} $out/LICENSES.md
            cp ${root + "/examples"}/*.{idr,expected,stdin,argv} $out/examples/
            ${lib.concatMapStrings (e: "rm $out/${lib.removeSuffix ".idr" e.path}.*\n") examples.wrong}
          '';
    in
    lib.throwIf (unknown != [ ]) "idris2: Idris 2 has no library `${lib.head unknown}'" (
      cp.mkLanguage pkgs {
        id = "idris2";
        inherit src;
        source = source // {
          examples = examples.right;
        };
      }
    );
in
{
  # What flakeModules.default calls for `paidia.languages.idris2` (modules/playgrounds.nix).
  flake.engines.idris2 = cp.mkEngine "idris2" mkIdris2Engine;

  perSystem =
    { config, pkgs, ... }:
    let
      idris2 = self.engines.idris2 pkgs { };
    in
    {
      toolchains.idris2.source = "https://github.com/idris-lang/Idris2";

      packages = {
        inherit idris2;
        idris2-chez = import ./_idris2/chez.nix { inherit pkgs root; };

        idris2-workers = config.npmTask {
          name = "idris2-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            ../../languages/ended.ts
            (root + "/source.json")
            ../../languages/answers.ts
            ../../languages/nested.ts
            ../../languages/show.ts
          ];
          script = "node languages/idris2/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        idris2-conformance = cp.checkLanguage pkgs idris2 {
          invalid.text = "module Main\nmain : IO ()\nmain = putStrLn (\n";
          diagnostic.text = "module Main\nmain : IO ()\nmain = putStrLn 1\n";
          hover = {
            text = "module Main\nmain : IO ()\nmain = putStrLn \"a\"\n";
            line = 2;
            character = 8;
            contains = "putStrLn";
          };
          completion = {
            text = "module Main\nmain : IO ()\nmain = putS\n";
            line = 2;
            character = 11;
            label = "putStrLn";
          };
        };

        idris2-behaviour = config.npmTask {
          name = "idris2-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/idris2/behaviour.check.ts ${idris2}";
        };

        idris2-native = config.npmTask {
          name = "idris2-native";
          full = true;
          files = [
            (root + "/native.check.ts")
            (root + "/native")
          ];
          nativeBuildInputs = [ pkgs.idris2 ];
          script = "node languages/idris2/native.check.ts ${idris2} languages/idris2/native";
        };

        idris2-libraries =
          let
            site = self.engines.idris2 pkgs {
              # `network' needs `linear', and LSP-lib needs `contrib'.
              libraries = [
                "network"
                (lib.findFirst (
                  p: p.pname == "lsp-lib"
                ) null pkgs.idris2Packages.idris2Lsp.propagatedIdrisLibraries)
              ];
              sources = {
                "Greeting" = root + "/fixtures/Greeting.idr";
                Shapes = root + "/fixtures/Shapes";
              };
            };
          in
          config.npmTask {
            name = "idris2-libraries";
            full = true;
            files = [
              (root + "/libraries.check.ts")
              (root + "/pack.ts")
            ];
            script = ''
              refused() {
                if node languages/idris2/pack.ts $TMPDIR/out $1 $TMPDIR/c 2> $TMPDIR/log; then exit 1; fi
                grep -F "$2" $TMPDIR/log
              }
              made=$TMPDIR/c/idris2-${source.version}
              mkdir -p $made/{support,{prelude,base}-0,{one,two}-1/2024,beep-1/lib}
              touch $made/beep-1/lib/libbeep.so $made/{one,two}-1/2024/Data.ttc
              printf 'package one\ndepends = base >= 0, nosuch\n' > $made/one-1/one.ipkg
              refused beep "The library beep has a C part, libbeep.so"
              refused one "The library one needs nosuch, which is not there"
              refused two,one "The module Data is in two and in one"
              refused other "There is no library other"
              node languages/idris2/libraries.check.ts ${site}
            '';
            # For the binary cache (modules/dev/cache.nix), another site beside it.
            passthru.sites = [
              site
              (self.engines.idris2 pkgs { sources.Square = root + "/fixtures/Shapes/Square.idr"; })
            ];
          };
      };
    };
}
