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
# seconds. The release is 5.2.0minus39 (compiler `5.2.0+ox'), the one
# js_of_ocaml 6.3.2+ox and Merlin 5.2.1-502+ox2 are built for; OxCaml's newer
# 5.4 release has no Merlin yet.
#
# js_of_ocaml carries one patch (js_of_ocaml-rigid-ids.patch, to its runtime's
# input_value). OxCaml's type checker gives each rigid variable of a kind's
# decision diagram an id of 2^(word_size - 3) plus a hash: above 2^61 in the
# .cmi files the native compiler writes, which a 32-bit runtime cannot read
# ("input_value: integer too large"), and from 2^29 in the type checker
# compiled to JavaScript. The patch reads the one as the other, so that the
# toplevel and Merlin load the .cmi files and agree with the ids they
# compute. A diagram is ordered by id, and the 29 bits keep a hash's order
# only where its 30th bit does not decide it: the patch checks each diagram it
# reads and fails loudly if dropping that bit reordered one.
#
# wasm_of_ocaml carries the same repair in its runtime
# (wasm_of_ocaml-rigid-ids.patch, to marshal.wat's input_value), where OCaml's
# integers have 31 bits and the ids start at 2^29 too; it does not check the
# order, which the js_of_ocaml build's check has shown intact for every .cmi
# read. Without it the WebAssembly toplevel dies reading the first interface.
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

  release = "5.2.0minus39";
  tools = {
    js_of_ocaml-compiler = "6.3.2+ox";
    js_of_ocaml = "6.3.2+ox";
    js_of_ocaml-toplevel = "6.3.2+ox";
    merlin-lib = "5.2.1-502+ox2";
    qcheck-core = "*";
    ocamlfind = "*";
    wasm_of_ocaml-compiler = "6.3.2+ox";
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
in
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
    _: prev: {
      # opam builds binaryen from source (with ninja, which opam-nix does not
      # map); nixpkgs' is the same program.
      binaryen-bin = pkgs.binaryen;
      wasm_of_ocaml-compiler = prev.wasm_of_ocaml-compiler.overrideAttrs (old: {
        patches = (old.patches or [ ]) ++ [ ./wasm_of_ocaml-rigid-ids.patch ];
      });
      js_of_ocaml-compiler = prev.js_of_ocaml-compiler.overrideAttrs (old: {
        patches = (old.patches or [ ]) ++ [ ./js_of_ocaml-rigid-ids.patch ];
      });
    }
  )
