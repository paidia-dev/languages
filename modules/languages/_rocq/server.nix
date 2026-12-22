# Rocq as the package on a remote runs it (rocq-server.nix), from nixpkgs' `rocqPackages_9_3':
#
#   import ./_rocq/server.nix { inherit pkgs; }  ->  {
#     version     Rocq's
#     src         rocq-lsp's source, for its grammar
#     rocq        Rocq itself (`rocq compile'), the checks' oracle
#     mathcomp    MathComp, for its version
#     runtime     what the jail holds: rocq-lsp's program (`coq-lsp'), and what it loads, the
#                 Standard Library, MathComp, and the plugins of Rocq, Elpi (Hierarchy Builder's)
#                 and rocq-lsp with the OCaml libraries under them
#     parts       the packages it holds files of, for their notices
#     env         the variables that name what it loads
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
  inherit (ocamlPackages) ocaml findlib zarith;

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
  ocamlTree = "lib/ocaml/${ocaml.version}/site-lib";
  parts = lib.unique (
    lib.concatMap withPropagated [
      rocq
      rocq-lsp
      rocqPackages.stdlib
      mathcomp
    ]
  );
  libraries = pkgs.buildEnv {
    name = "rocq-libraries-${rocq.version}";
    # nixpkgs installs an OCaml library, by whose META file Rocq finds a plugin, in `dev'.
    paths = lib.concatMap (p: [
      p
      (lib.getDev p)
    ]) parts;
    pathsToLink = [
      "/${rocqTree}"
      "/${ocamlTree}"
    ];
  };

  # Of OCaml and its libraries rocq-lsp needs at run time only the plugins (`.cmxs') and the META
  # files that name them. A copy without the rest, and without the names of the packages it came
  # from, leaves the compiler and the libraries' `dev' and `doc' outputs out of the jail; and CSDP,
  # the solver that Rocq's `psatz' needs (docs/plan.md L46).
  built = [
    rocq
    ocaml
    findlib
    zarith
    pkgs.csdp
  ];
  runtime =
    pkgs.runCommand "rocq-server-runtime-${rocq.version}"
      {
        nativeBuildInputs = [ pkgs.removeReferencesTo ];
        disallowedReferences = built;
      }
      ''
        mkdir -p $out/bin $out/lib/ocaml
        cp ${lib.getExe rocq-lsp} $out/bin/
        cp -r --no-preserve=mode ${rocq}/lib/coq $out/lib/
        cp -rL --no-preserve=mode ${libraries}/lib/coq/. $out/lib/coq/
        for tree in ${ocaml}/lib/ocaml ${libraries}/lib/ocaml; do
          (cd $tree && find -L . -type f \( -name META -o -name '*.cmxs' \) \
            -exec cp --parents --no-preserve=mode -t $out/lib/ocaml {} +)
        done
        touch $out/lib/findlib.conf
        chmod u+w $out/bin/*
        find $out/bin $out/lib/ocaml -type f -exec remove-references-to \
          ${lib.concatMapStringsSep " " (p: "-t ${p}") built} {} +
      '';
in
{
  inherit
    src
    rocq
    mathcomp
    runtime
    ;
  inherit (rocq) version;

  # What `runtime' holds files of (`seq' is a name without code).
  parts = lib.filter (p: p ? src && p != ocamlPackages.seq) parts ++ [ ocaml ];
  env = {
    ROCQPATH = "${runtime}/${rocqTree}";
    OCAMLPATH = "${runtime}/${ocamlTree}:${runtime}/lib/ocaml";
    # In place of the two store paths compiled into the program, which the copy leaves out: Rocq's
    # own library, and findlib's settings (an empty file: `OCAMLPATH' says it all).
    ROCQLIB = "${runtime}/lib/coq";
    OCAMLFIND_CONF = "${runtime}/lib/findlib.conf";
  };
}
