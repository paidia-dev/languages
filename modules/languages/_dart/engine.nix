# Dart's compiler and language server for a browser, from the sources of the Dart SDK, for the Dart
# package (modules/languages/dart.nix, docs/plan.md L52):
#
#   compiler   compiler.wasm and compiler.mjs: dart2wasm, the SDK's compiler to WebAssembly,
#              compiled by itself (languages/dart/engine/compiler.dart); compiler.support.js, its
#              test of the browser
#   server     server.wasm and server.mjs: the analysis server, which speaks LSP, compiled the
#              same way (languages/dart/engine/server.dart)
#   platform   platform.dill: Dart's libraries as the compiler reads them; library.json: their
#              sources, which the server reads; support.json: what a program that uses files is
#              compiled with (languages/dart/engine/start.dart and the Dart team's `package:file')
#   licences   dart.LICENSES.txt: the licences of all of it
#   pack       the scripts that pack a site's Dart packages and check that they compile
#
# nixpkgs' `dart', the Dart team's binaries, compiles them, as the Dart team compiles its SDK with an
# earlier one; it may be a patch release behind. The packages the SDK takes from other repositories
# are those of its file DEPS at the release, by commit; only those that ours need are here.
#
# Three patches, each with its reasons at its top: compiler.patch, for the compiler; libraries.patch,
# for the libraries of a program; file.patch, for `package:file'. The compiler and the server are
# themselves compiled with the unchanged libraries of nixpkgs' `dart'.
#
# To move to a newer release: change `version' and the revisions to those of its DEPS, take the
# hashes that the errors name, and run the package's checks.
{
  lib,
  stdenvNoCC,
  fetchFromGitHub,
  dart,
  nodejs,
  # languages/dart
  root,
}:
let
  # A file of languages/dart/engine, on its own: a change of another leaves what it makes.
  engine = file: "${root + "/engine/${file}"}";

  # pack.ts, check.ts and library.ts, with what they import.
  pack = "${
    lib.fileset.toSource {
      inherit root;
      fileset = lib.fileset.unions [
        (root + "/engine/pack.ts")
        (root + "/engine/check.ts")
        (root + "/engine/library.ts")
        (root + "/engine/comments.ts")
        (root + "/places.ts")
        (root + "/sources.ts")
      ];
    }
  }/engine";

  version = "3.14.5";

  sdk = fetchFromGitHub {
    owner = "dart-lang";
    repo = "sdk";
    tag = version;
    hash = "sha256-AWpur85TSby8vHfe0tVaNQ7IxCD6wKnkqejkgUhLxoI=";
  };

  packages =
    lib.mapAttrs
      (
        name:
        {
          owner ? "dart-lang",
          repo ? name,
          rev,
          hash,
        }:
        fetchFromGitHub {
          inherit
            owner
            repo
            rev
            hash
            ;
        }
      )
      {
        core = {
          rev = "08e4022160c465780690c43ffdbce60812975d2c";
          hash = "sha256-EW6GEY2oQzUeWKjHtm6GDRKQJlHE2RM1oNH4B51m7SI=";
        };
        dart_style = {
          rev = "5a9534fad9ff2faba89596a70323d2b1f1bcf163";
          hash = "sha256-FYZH6SZLRy3SC0D8l/p9tEHwVJ4TFI7HWPEp3PT5j/o=";
        };
        http = {
          rev = "d8e8e9cd1ae6ed0f0339cfa0f47f92e837a786f5";
          hash = "sha256-I0frboRCwJ0umUP1IlgHQuCnLAxlSPCaPBOV4xtSvwI=";
        };
        leak_tracker = {
          rev = "f5620600a5ce1c44f65ddaa02001e200b096e14c";
          hash = "sha256-seMD2yQO3uh2IkiDvTLerQCEcYEIZyQmm5l5U20+hak=";
        };
        native = {
          rev = "27f767827be80615378e3c0b2d936ac8b4cefaa8";
          hash = "sha256-44vsl29IPu9SiO5p0uibVEq4NMCCcDUBa4FMZs+edHc=";
        };
        protobuf = {
          owner = "google";
          repo = "protobuf.dart";
          rev = "a73edc98c98fb25152aa3f12c1b9db91594c1369";
          hash = "sha256-2U7tFSTSlenq7SmAZlQX5ZCEDBUBM+yHI7r7hqFMk+k=";
        };
        shelf = {
          rev = "ec6c15dcad7bedbde00d6c356bded07608834bd6";
          hash = "sha256-VWIR+ieslcVYg62TP+FLvSeEKAJ9MRGxTtFOXDqW6KE=";
        };
        tools = {
          rev = "d87eaf7946e7939592c876ea6fb2fa1d72929efe";
          hash = "sha256-11mkkEpD3NKh/dZhF2YAq25gr3ZauaDMxN3DhAtzEiU=";
        };
        web = {
          rev = "ec71a4c303acb4dc15f2cf4ec2579802395653d7";
          hash = "sha256-hoOmBTyionDlWFF8Uwcy4oTcwyUW1eKtXWw6XWCV+nk=";
        };
      };

  # A build in the SDK's source tree, with the packages in their places and a list of them. What it
  # does not change stays in the store.
  build =
    name: patches: script:
    stdenvNoCC.mkDerivation {
      pname = "dart-${name}";
      inherit version patches;
      nativeBuildInputs = [
        dart
        nodejs
      ];
      unpackPhase = ''
        runHook preUnpack
        mkdir -p source/third_party/pkg
        cd source
        cp -r --no-preserve=mode ${sdk}/pkg ${sdk}/sdk .
        for entry in ${sdk}/*; do
          [[ -e ''${entry##*/} ]] || ln -s $entry .
        done
        ln -s ${sdk}/third_party/pkg/* third_party/pkg/
        ${lib.concatLines (lib.mapAttrsToList (dir: from: "ln -s ${from} third_party/pkg/${dir}") packages)}
        runHook postUnpack
      '';
      patchFlags = [
        "-p1"
        "-F0"
      ];
      dontConfigure = true;
      dontFixup = true;
      buildPhase = ''
        runHook preBuild
        export HOME=$TMPDIR
        node ${engine "packages.ts"} . analysis_server linter dart2wasm dev_compiler file
        mkdir out
        ${script}
        runHook postBuild
      '';
      installPhase = ''
        runHook preInstall
        cp -r out $out
        runHook postInstall
      '';
    };

  # An entry of languages/dart/engine, compiled to WebAssembly.
  compile =
    name: patches:
    build name patches ''
      mkdir -p pkg/playground/bin
      cp ${engine "${name}.dart"} pkg/playground/bin/${name}.dart
      dart compile wasm -O2 --minify --no-source-maps --packages=.dart_tool/package_config.json \
        -E--depfile=$PWD/out/${name}.d pkg/playground/bin/${name}.dart -o out/${name}.wasm
    '';

  compiler = compile "compiler" [ ./compiler.patch ];

  server = compile "server" [ ];

  platform = build "platform" [ ./compiler.patch ./libraries.patch ] ''
    dart --packages=.dart_tool/package_config.json pkg/front_end/tool/compile_platform.dart \
      --target=dart2wasm --exclude-source --single-root-scheme=org-dartlang-sdk \
      --single-root-base=$PWD/sdk/ dart:core org-dartlang-sdk:///lib/libraries.json \
      ${dart}/lib/_internal/vm_platform.dill out/platform.dill outline.dill
    rm -f out/platform.dill.d
    node ${pack}/library.ts ${sdk} ${version} out/library.json
    cp -r --no-preserve=mode ${packages.tools}/pkgs/file file
    patch -d file -p1 -F0 < ${./file.patch}
    node ${pack}/pack.ts out/support.json --start ${engine "start.dart"} file \
      third_party/pkg/core/pkgs/path pkg/meta
  '';

  licences = build "licences" [ ] ''
    node ${engine "licences.ts"} . ${version} ${engine "utf8-decoder.LICENSE"} \
      ${sdk}/third_party/double-conversion/LICENSE ${compiler}/compiler.d ${server}/server.d \
      > out/dart.LICENSES.txt
  '';
in
{
  inherit
    version
    compiler
    server
    platform
    licences
    pack
    ;
}
