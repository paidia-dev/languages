# Koka's language server for WebAssembly, as a reactor: `koka-lsp.wasm' and
# its JavaScript glue `jsffi.mjs'. It is the `koka-lsp-wasm' executable of
# Koka's `dev' branch, built as Koka's own workflow builds it and optimised by
# wasm-opt -O4, with four changes:
#   - reactor.patch: the server does not read stdin. The host calls the exported
#     `start' once, then `handleMessage' with each LSP message (JSON text);
#     replies leave through `globalThis.kokaPost'. GHC's scheduler runs the
#     server's thread between those calls, so nothing blocks and no
#     SharedArrayBuffer is needed (the framework's docs/plan.md D7).
#   - diagnostics.patch: a document without errors gets its empty list, with
#     its version. Without it the server says nothing of one that had none
#     before.
#   - completion.patch: a call has no place for an implicit or an optional
#     argument, which Koka fills in; and the clauses of a handler's template
#     are set in by one step from its line, not by the line's own indentation
#     once more.
#   - columns.patch: a column counts the UTF-16 units that LSP counts, not the
#     bytes of the source.
#
# The build:
#   - lsp and lsp-types are the fork of haskell/lsp that Koka's cabal.project
#     names. Its `websockets' flag, off here, keeps out the network package,
#     which does not build for WASI. The fork's demo executables, test suites
#     and extra libraries are cut from its .cabal files, so that cabal does
#     not look for their dependencies.
#   - The rest, aeson, lens and their dependencies (hackage.nix: 81 packages),
#     come from Hackage by hash, each with its latest .cabal revision where
#     Hackage has one, and are built as local packages with no package index
#     (`active-repositories: :none').
#   - koka.cabal loses the native executables, the test suite and its
#     `build-tools: alex', as for the compiler.
#   - Template Haskell (lens, lsp-types) runs through GHC's external
#     interpreter in Node.js, which the wasm32-wasi-ghc package wraps in. It
#     loads libraries as shared objects, so they are built shared, as
#     ghc-wasm-meta's cabal.th.config says.
#   - `post-link.mjs' turns the module's `ghc_wasm_jsffi' section (the
#     `foreign import javascript' snippets) into `jsffi.mjs'. It runs on the
#     module before wasm-opt, which drops that section.
{
  inputs,
  pkgs,
  toolchain,
}:
let
  # The commit of Koka's cabal.project (source-repository-package).
  lspFork = pkgs.fetchFromGitHub {
    owner = "TimWhiting";
    repo = "lsp";
    rev = "e744cb200cc054a06d9fd698bf4263a9cb1b51b1";
    hash = "sha256-wfyw1RvBM5MoLclKtT0ft9zCAHDbrbyz/Moq8aurnB8=";
  };
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "koka-lsp-wasm";
  inherit (toolchain) version;
  src = inputs.koka-dev;
  # GHC's link step runs post-link.mjs, which is a Node.js script.
  nativeBuildInputs = toolchain.nativeBuildInputs ++ [ pkgs.nodejs ];
  patches = [
    ./reactor.patch
    ./diagnostics.patch
    ./completion.patch
    ./columns.patch
  ];
  postPatch = ''
    ${toolchain.cut}
    cut '^(executable koka(-plain|-playground)?|test-suite koka-test)$' koka.cabal
    sed -i '/^ *build-tools:/,/^ *alex$/d' koka.cabal
    mkdir deps
    cp -r ${lspFork}/lsp ${lspFork}/lsp-types deps/
    chmod -R u+w deps
    cut '^(executable|test-suite|benchmark) ' deps/lsp/lsp.cabal
    cut '^(executable|test-suite|benchmark) |^library (metamodel|lsp-types-quickcheck)$' \
      deps/lsp-types/lsp-types.cabal
    ${toolchain.unpack (import ./hackage.nix)}
    {
      echo "packages: . deps/*/"
      echo "active-repositories: :none"
      echo "constraints: lsp -websockets"
      cat ${inputs.ghc-wasm-meta}/cabal.project.local
    } > cabal.project
  '';
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR CABAL_DIR=$TMPDIR/cabal
    mkdir -p $CABAL_DIR
    # ghc-wasm-meta's cabal.th.config, without the repository.
    printf '%s\n' "jobs: $NIX_BUILD_CORES" "shared: True" "library-for-ghci: False" \
      "executable-stripping: False" "library-stripping: False" > $CABAL_DIR/config
    cabal build exe:koka-lsp-wasm \
      --with-compiler=wasm32-wasi-ghc --with-hc-pkg=wasm32-wasi-ghc-pkg \
      --with-hsc2hs=wasm32-wasi-hsc2hs
    wasm="$(find dist-newstyle -name koka-lsp-wasm.wasm -path '*wasm32-wasi*')"
    "$(wasm32-wasi-ghc --print-libdir)/post-link.mjs" -i "$wasm" -o jsffi.mjs
    wasm-opt -O4 "$wasm" -o koka-lsp.wasm
    runHook postBuild
  '';
  installPhase = ''
    mkdir -p $out
    cp koka-lsp.wasm jsffi.mjs $out/
  '';
  passthru.lsp = "${lspFork}/lsp";
}
