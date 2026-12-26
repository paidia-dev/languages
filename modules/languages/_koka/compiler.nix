# Koka's compiler for WebAssembly: `koka.wasm', the `koka-playground'
# executable of Koka's `dev' branch. It compiles a program and the modules it
# imports to JavaScript, and prints one JSON line (`"success": true' or false,
# and the messages). Built as Koka's own workflow builds it
# (.github/workflows/playground.yml) and optimised by wasm-opt -O4, as
# util/playground.kk does, with three changes. playground.patch: it is a reactor
# that compiles program after program, and keeps the library modules it has
# loaded (docs/plan.md L81); and it prints the compiler's warnings on success
# too, which it dropped (the framework's docs/plan.md D59). columns.patch, as in
# the language server (lsp.nix): a column counts UTF-16 units, not bytes. Koka's
# layout compares columns, so a line below an opening brace is lined up as the
# reader sees it, also behind letters outside ASCII, where `koka' asks for more
# spaces.
#
# koka-playground needs only GHC's own libraries and four packages from
# Hackage, fetched by hash and built as local packages with no package index
# (`active-repositories: :none'). The other executables (the native compiler,
# the language servers) and the test suite are cut from koka.cabal first, so
# that cabal does not look for their dependencies. The `allow-newer' and
# `installed' constraints are ghc-wasm-meta's (its cabal.project.local).
{
  inputs,
  pkgs,
  toolchain,
}:
pkgs.stdenvNoCC.mkDerivation {
  pname = "koka-playground-wasm";
  inherit (toolchain) version;
  src = inputs.koka-dev;
  patches = [
    ./playground.patch
    ./columns.patch
  ];
  inherit (toolchain) nativeBuildInputs;
  postPatch = ''
    ${toolchain.cut}
    cut '^(executable koka(-lsp-wasm|-plain)?|test-suite koka-test)$' koka.cabal
    sed -i '/^ *build-tools:/,/^ *alex$/d' koka.cabal
    mkdir deps
    ${toolchain.unpack {
      "async-2.2.6".hash = "sha256-FIVxvBiAAxASQdpsSRMdBzJOY6iO0oOoTe8ulpRZlhk=";
      "hashable-1.5.1.0".hash = "sha256-7Qt8EM6Syf/kVCDa3DjG0520hv82M/8TVnzJ9195sRI=";
      "FloatingHex-0.5".hash = "sha256-o6N6Dzc6CaEmGVS3N5WacSm3nj6Pd1uYG75Ku4UBaDA=";
      "unordered-containers-0.2.21".hash = "sha256-OyrRUitUbmGWAVMlfR5dI57uxeg9qEfVy02Jalu3+cA=";
    }}
    {
      echo "packages: . deps/*/"
      echo "active-repositories: :none"
      cat ${inputs.ghc-wasm-meta}/cabal.project.local
    } > cabal.project
  '';
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR CABAL_DIR=$TMPDIR/cabal
    mkdir -p $CABAL_DIR
    echo "jobs: $NIX_BUILD_CORES" > $CABAL_DIR/config
    cabal build exe:koka-playground \
      --with-compiler=wasm32-wasi-ghc --with-hc-pkg=wasm32-wasi-ghc-pkg \
      --with-hsc2hs=wasm32-wasi-hsc2hs
    wasm-opt -O4 "$(find dist-newstyle -name koka-playground.wasm -path '*wasm32-wasi*')" -o koka.wasm
    runHook postBuild
  '';
  installPhase = ''
    mkdir -p $out
    cp koka.wasm $out/koka.wasm
  '';
}
