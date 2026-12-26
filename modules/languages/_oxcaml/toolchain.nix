# The OxCaml toolchain (the framework's docs/plan.md D25): OxCaml's compiler, js_of_ocaml,
# Merlin and QCheck, resolved by opam's own solver over OxCaml's opam
# repository layered on the official one, each package of the solution a
# derivation (tweag's opam-nix). Called by modules/languages/oxcaml.nix:
#
#   import ./toolchain.nix { inherit inputs lib pkgs; } { libraries = { }; }
#       the solved package set (an opam-nix scope) for one system.
#
# This is import-from-derivation: evaluating it runs the solver. Nothing but
# OxCaml's own outputs and checks may evaluate it. Nothing comes from
# cache.nixos.org or OxCaml's own cache (which serves its CI only): the first
# build compiles the compiler and every package from source. The binary cache
# of docs/plan.md L7 holds the language's package, not these. Each source is
# fetched from opam's archive cache first (`fromOpamCache' below).
#
# Exact versions. OxCaml builds each tool for one compiler release, and left to
# choose among versions opam's solver takes minutes over these repositories,
# past the 60 seconds opam-nix gives it. Asked for exact versions it answers in
# seconds. The release is 5.4.0-ox9 (compiler `5.4.0+ox'), the one
# js_of_ocaml 6.4.1+ox and Merlin 5.6.1-504+ox are built for.
#
# js_of_ocaml and wasm_of_ocaml carry the OCaml package's two patches
# (_ocaml/compilers.nix), and wasm_of_ocaml one of its own, from a later version of it
# (wasm_of_ocaml-open-lib.patch): in OxCaml `caml_dynlink_open_lib' has two arguments.
#
# wasm_of_ocaml needs binaryen, which opam builds from source with ninja,
# which opam-nix does not map to a package: nixpkgs' binaryen stands in.
{
  inputs,
  pkgs,
}:
{
  libraries ? { },
}:
let
  opam-nix = inputs.opam-nix.lib.${pkgs.stdenv.hostPlatform.system};

  release = "5.4.0-ox9";
  tools = {
    js_of_ocaml-compiler = "6.4.1+ox";
    js_of_ocaml = "6.4.1+ox";
    js_of_ocaml-toplevel = "6.4.1+ox";
    merlin-lib = "5.6.1-504+ox";
    qcheck-core = "*";
    ocamlfind = "*";
    wasm_of_ocaml-compiler = "6.4.1+ox";
  };
  inherit (pkgs) lib;

  # opam's archive cache, which holds each archive of the opam repository by its checksum:
  # https://opam.ocaml.org/cache/<algo>/<first two hex digits>/<hex>.
  opamCacheUrl =
    checksum:
    let
      sri = builtins.convertHash (checksum // { toHashFormat = "sri"; });
      hex = builtins.convertHash {
        hash = sri;
        toHashFormat = "base16";
      };
    in
    "https://opam.ocaml.org/cache/${lib.head (lib.splitString "-" sri)}/${builtins.substring 0 2 hex}/${hex}";

  # The checksum of a fetchurl call as opam-nix makes it: `hash' (an md5, as SRI), or
  # `sha512' or `sha256' (hex).
  checksumOf =
    args:
    if args.hash or "" != "" then
      { inherit (args) hash; }
    else if args.sha512 or "" != "" then
      {
        hash = args.sha512;
        hashAlgo = "sha512";
      }
    else if args.sha256 or "" != "" then
      {
        hash = args.sha256;
        hashAlgo = "sha256";
      }
    else
      null;

  # Every source of the scope, a package's own and its extra sources, comes from opam's cache
  # first and its upstream second, as opam itself fetches: opam-nix fetches each with the
  # scope's `nixpkgs.fetchurl'. Why: an upstream under maintenance can answer 200 with a page
  # of its own, which fails the checksum, and fetchurl tries the next URL only when a download
  # fails. A fixed-output path is named by its checksum, so this changes no output path and
  # rebuilds nothing.
  fromOpamCache = _: prev: {
    nixpkgs = prev.nixpkgs.extend (
      _: super: {
        fetchurl =
          args:
          let
            checksum = if builtins.isAttrs args then checksumOf args else null;
          in
          super.fetchurl (
            if checksum == null then
              args
            else
              let
                urls = args.urls or [ args.url ];
              in
              removeAttrs args [ "url" ]
              // {
                # fetchurl names the file after the first URL; the upstream's name keeps the
                # output path.
                name = args.name or (baseNameOf (toString (builtins.head urls)));
                urls = [ (opamCacheUrl checksum) ] ++ urls;
              }
          );
      }
    );
  };

  # Many of OxCaml's packages are directories of one repository (`x-subpath' in the opam file, which
  # opam-nix does not read). A package's opam file is the one that names its archive: the version in
  # the file may differ from its directory's.
  inSubpath =
    drv:
    let
      versions = "${inputs.oxcaml-opam-repository}/packages/${drv.pname}";
      opam =
        lib.findFirst (text: lib.any (url: lib.hasInfix url text) (lib.toList (drv.src.urls or [ ]))) ""
          (
            map (version: builtins.readFile "${versions}/${version}/opam") (
              lib.filter (lib.hasPrefix "${drv.pname}.") (lib.attrNames (builtins.readDir versions))
            )
          );
      subpath = builtins.match ".*\nx-subpath: \"([^\"]+)\".*" opam;
    in
    if lib.isDerivation drv && drv ? pname && builtins.pathExists versions && subpath != null then
      drv.overrideAttrs { postUnpack = "sourceRoot+=/${lib.head subpath}"; }
    else
      drv;
in
(
  (
    (opam-nix.queryToScope
      {
        repos = [
          inputs.oxcaml-opam-repository
          inputs.opam-repository
        ];
        resolveArgs.dev = true;
      }
      (
        {
          oxcaml-compiler = release;
        }
        // tools
        // libraries
      )
    ).overrideScope
      fromOpamCache
  ).overrideScope
    (
      _: prev:
      lib.mapAttrs (_: inSubpath) prev
      // {
        # opam builds binaryen from source (with ninja, which opam-nix does not
        # map); nixpkgs' is the same program.
        binaryen-bin = pkgs.binaryen;
      }
    )
).overrideScope
  (
    lib.composeExtensions (import ../_ocaml/compilers.nix) (
      _: prev: {
        wasm_of_ocaml-compiler = prev.wasm_of_ocaml-compiler.overrideAttrs (old: {
          patches = old.patches ++ [ ./wasm_of_ocaml-open-lib.patch ];
        });
      }
    )
  )
