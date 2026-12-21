# Rocq as the package on a remote runs it (rocq-server.nix), from nixpkgs' `rocqPackages_9_3':
#
#   import ./_rocq/server.nix { inherit pkgs; }  ->  {
#     version     Rocq's
#     src         rocq-lsp's source, for its grammar
#     rocq        Rocq itself (`rocq compile'), the checks' oracle
#     mathcomp    MathComp, for its version
#     rocq-lsp    the language server; its program is still `coq-lsp'
#     libraries   as one tree, what both load: the Standard Library, MathComp, and the plugins of
#                 Rocq, Elpi (Hierarchy Builder's) and rocq-lsp with the OCaml libraries under them
#     env         the variables that name it
#   }
#
# rocq-lsp is built from the commit that Rocq 9.3.1's own CI builds and tests with it
# (dev/ci/ci-basic-overlay.sh, `rocq_lsp'): upstream has released none for a Rocq after 9.1, and
# nixpkgs none after that. It is built as upstream's opam file says, without a patch: dune, on the
# installed Rocq in place of the vendored one.
{ pkgs }:
let
  inherit (pkgs) lib;
  rocqPackages = pkgs.rocqPackages_9_3;
  rocq = rocqPackages.rocq-core;
  inherit (rocqPackages) mathcomp;
  inherit (rocq) ocamlPackages;

  src = pkgs.fetchFromGitHub {
    owner = "rocq-community";
    repo = "rocq-lsp";
    rev = "2635f097ef1fa6523aa8367d69bd809125197d7a";
    hash = "sha256-526OasbcsHXUdjOoO09TBlTfu7afMFOG6D8FlZ/FWaY=";
  };

  rocq-lsp = ocamlPackages.buildDunePackage {
    pname = "coq-lsp";
    version = "0.2.5+${rocq.version}";
    inherit src;

    # Rocq's and its libraries' sources, submodules that a build beside them would take.
    postPatch = "rm -rf vendor";

    nativeBuildInputs = [ ocamlPackages.menhir ];
    propagatedBuildInputs = [
      rocq
    ]
    ++ (with ocamlPackages; [
      cmdliner
      dune-build-info
      findlib
      memprof-limits
      menhirLib
      ppx_compare
      ppx_deriving
      ppx_deriving_yojson
      ppx_hash
      ppx_import
      ppx_inline_test
      ppx_sexp_conv
      sexplib
      tyxml
      uri
      yojson
      zarith
    ]);

    meta = {
      description = "Language server for the Rocq prover";
      homepage = "https://github.com/rocq-community/rocq-lsp";
      license = lib.licenses.lgpl21Plus;
      mainProgram = "coq-lsp";
    };
  };

  # A package with every one it propagates.
  withPropagated = p: [ p ] ++ lib.concatMap withPropagated (p.propagatedBuildInputs or [ ]);
  rocqTree = "lib/coq/${rocq.rocq-version}/user-contrib";
  ocamlTree = "lib/ocaml/${ocamlPackages.ocaml.version}/site-lib";
  libraries = pkgs.buildEnv {
    name = "rocq-libraries-${rocq.version}";
    # nixpkgs installs an OCaml library, by whose META file Rocq finds a plugin, in `dev'.
    paths =
      lib.concatMap
        (p: [
          p
          (lib.getDev p)
        ])
        (
          lib.unique (
            lib.concatMap withPropagated [
              rocq
              rocq-lsp
              rocqPackages.stdlib
              mathcomp
            ]
          )
        );
    pathsToLink = [
      "/${rocqTree}"
      "/${ocamlTree}"
    ];
  };
in
{
  inherit
    src
    rocq
    rocq-lsp
    mathcomp
    libraries
    ;
  inherit (rocq) version;

  env = {
    ROCQPATH = "${libraries}/${rocqTree}";
    OCAMLPATH = "${libraries}/${ocamlTree}";
  };
}
