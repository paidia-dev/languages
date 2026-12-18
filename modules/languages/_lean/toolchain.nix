# Lean 4 built from source, natively, at the version the package runs (a helper of
# modules/languages/lean.nix, imported by hand: the `_` keeps the lister away).
#
#   import ./_lean/toolchain.nix { inherit pkgs; }  ->  { lean, cadical, src, version }
#
# nixpkgs' `lean4` (4.35.0 in this lock) with the source and version moved to the newest
# stable release (rule 6). Since 4.36 Lean links CaDiCaL (`bv_decide`'s SAT solver) into its
# own libraries: CMake fetches it with git unless it is given the program, a static library
# and the headers, all three. `cadical` builds them from nixpkgs' CaDiCaL source (the same
# tag, rel-3.0.1) with Lean's own makefile (`src/cadical.mk`) and the flags Lean's CMake
# would pass: position-independent, hidden symbols, no `closefrom`.
{ pkgs }:
let
  version = "4.37.1";

  src = pkgs.fetchFromGitHub {
    owner = "leanprover";
    repo = "lean4";
    tag = "v${version}";
    hash = "sha256-hQrGbXoGd6/j2taKTGeY3XQ+clK5YFHYPHoQhDgBZms=";
  };

  cadical = pkgs.stdenv.mkDerivation {
    pname = "lean-cadical";
    version = "3.0.1";
    inherit (pkgs.cadical.override { version = "3.0.1"; }) src;
    dontConfigure = true;
    # cadical.mk writes its outputs two directories up, as Lean's CMake lays it out.
    buildPhase = ''
      runHook preBuild
      mkdir -p tree/a/b
      cp -r src tree/a/b/
      make -C tree/a/b -j$NIX_BUILD_CORES -f ${src}/src/cadical.mk \
        CXX=$CXX AR=$AR CXXFLAGS="-fPIC -fvisibility=hidden -DNCLOSEFROM"
      runHook postBuild
    '';
    installPhase = ''
      runHook preInstall
      install -Dm755 tree/cadical $out/bin/cadical
      install -Dm644 tree/libcadical.a $out/lib/libcadical.a
      mkdir -p $out/include
      cp src/*.hpp $out/include/
      runHook postInstall
    '';
    meta.license = pkgs.lib.licenses.mit;
  };

  isTheirs = p: (p.pname or "") == "cadical";

  lean = pkgs.lean4.overrideAttrs (old: {
    inherit version src;
    nativeBuildInputs = map (p: if isTheirs p then cadical else p) old.nativeBuildInputs;
    cmakeFlags = old.cmakeFlags ++ [
      (pkgs.lib.cmakeFeature "CADICAL" "${cadical}/bin/cadical")
      (pkgs.lib.cmakeFeature "CADICAL_LIB" "${cadical}/lib/libcadical.a")
      (pkgs.lib.cmakeFeature "CADICAL_INCLUDE_DIR" "${cadical}/include")
    ];
    # nixpkgs' own steps, with this CaDiCaL where they name theirs (its wrapper of `lean` puts
    # CaDiCaL on PATH); a nixpkgs that no longer names it fails here.
    postInstall =
      let
        theirs = "${pkgs.lib.findFirst isTheirs (throw "lean4 has no CaDiCaL") old.nativeBuildInputs}";
        ours = builtins.replaceStrings [ theirs ] [ "${cadical}" ] old.postInstall;
      in
      assert ours != old.postInstall;
      ours;
    # The version check runs `lean --version`; the tests need a git checkout.
    doCheck = false;
  });
in
{
  inherit
    lean
    cadical
    src
    version
    ;
}
