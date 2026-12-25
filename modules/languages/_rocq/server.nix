# Rocq as the package on a remote runs it (rocq-server.nix), from nixpkgs' `rocqPackages_9_3':
#
#   import ./_rocq/server.nix { inherit pkgs; }  ->  {
#     tree        where a package of `rocqPackages' has its libraries
#     version     Rocq's
#     src         rocq-lsp's source, for its grammar
#     rocq        Rocq itself (`rocq compile'), the checks' oracle
#     mathcomp    MathComp, for its version
#     runtime     what the jail holds: rocq-lsp's program (`coq-lsp'), and what it loads, the
#                 Standard Library, MathComp, the plugins of Rocq, Elpi (Hierarchy Builder's)
#                 and rocq-lsp with the OCaml libraries under them, and the solver of `psatz'
#     parts       the packages it holds files of, for their notices
#     env         the variables that name what it loads
#   }
#
# `more' adds packages of the same set to the runtime (docs/plan.md L61).
#
# rocq-lsp is built from the commit that Rocq 9.3.1's own CI builds and tests with it
# (dev/ci/ci-basic-overlay.sh, `rocq_lsp'): upstream has released none for a Rocq after 9.1, and
# nixpkgs none after that. It is built as upstream's opam file says, without a patch: dune, on the
# installed Rocq in place of the vendored one.
{
  pkgs,
  more ? [ ],
}:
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

  # The program that Rocq's `psatz' starts, which starts the solver CSDP. Rocq's own does that through
  # /bin/sh, which a jail does not have, and for as long as it takes (csdpcert.patch). Built alone:
  # Rocq stays nixpkgs' (cached).
  csdpcert = rocq.overrideAttrs (old: {
    pname = "csdpcert";
    patches = (old.patches or [ ]) ++ [ ./csdpcert.patch ];
    buildPhase = ''
      runHook preBuild
      dune build -p rocq-runtime -j $NIX_BUILD_CORES plugins/micromega/csdpcert.exe
      runHook postBuild
    '';
    installPhase = ''
      runHook preInstall
      install -D _build/default/plugins/micromega/csdpcert.exe $out/bin/csdpcert
      runHook postInstall
    '';
  });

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
      # `all_ssreflect', by which most books require it: deprecated since MathComp 2.5.
      mathcomp.ssreflect
    ]
    ++ lib.concatMap withPropagated more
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
  # from, leaves the compiler and the libraries' `dev' and `doc' outputs out of the jail.
  built = [
    rocq
    ocaml
    findlib
    zarith
  ];
  runtime =
    pkgs.runCommand "rocq-server-runtime-${rocq.version}"
      {
        nativeBuildInputs = [ pkgs.removeReferencesTo ];
        disallowedReferences = built;
      }
      ''
        mkdir -p $out/bin $out/solver $out/lib/ocaml
        cp ${lib.getExe rocq-lsp} $out/bin/
        cp ${csdpcert}/bin/csdpcert $out/solver/
        ln -s ${pkgs.csdp}/bin/csdp $out/solver/
        cp -r --no-preserve=mode ${rocq}/lib/coq $out/lib/
        cp -rL --no-preserve=mode ${libraries}/lib/coq/. $out/lib/coq/
        for tree in ${ocaml}/lib/ocaml ${libraries}/lib/ocaml; do
          (cd $tree && find -L . -type f \( -name META -o -name '*.cmxs' \) \
            -exec cp --parents --no-preserve=mode -t $out/lib/ocaml {} +)
        done
        touch $out/lib/findlib.conf
        chmod u+w $out/bin/* $out/solver/csdpcert
        find $out/bin $out/solver $out/lib/ocaml -type f -exec remove-references-to \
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
  tree = rocqTree;

  # What `runtime' holds files of (`seq' is a name without code), and the solver with the numeric
  # libraries under it (OpenBLAS, LAPACK in it).
  parts = lib.filter (p: p ? src && p != ocamlPackages.seq) parts ++ [
    ocaml
    pkgs.csdp
    pkgs.openblas
  ];
  env = {
    ROCQPATH = "${runtime}/${rocqTree}";
    OCAMLPATH = "${runtime}/${ocamlTree}:${runtime}/lib/ocaml";
    # In place of the two store paths compiled into the program, which the copy leaves out: Rocq's
    # own library, and findlib's settings (an empty file: `OCAMLPATH' says it all).
    ROCQLIB = "${runtime}/lib/coq";
    OCAMLFIND_CONF = "${runtime}/lib/findlib.conf";
    # The programs that Rocq finds: `csdpcert' and `csdp'. CSDP would start a thread for each of the
    # server's processors, and the jail has one: 400 rows took 2.3 s on one, over 40 s on sixteen.
    PATH = "${runtime}/solver";
    OMP_NUM_THREADS = "1";
  };
}
