# Hackage packages built for the in-browser GHC: the requested ones and the
# dependencies below them (closure.nix), at the versions and with the
# sources of the caller's nixpkgs, compiled by the same wasm32-wasi GHC the
# rootfs comes from. Output:
#
#   conf/<unit>.conf   the package database entries, with their paths as
#                      GHC's own libraries have them (`${pkgroot}/../lib/…')
#   units/<unit>/      the interface files (`.dyn_hi') of one package
#   so/<unit>.so       its shared library
#
# How: every package of the closure becomes a tarball of a file repository
# (`file+noindex'), so that cabal's solver picks only what the requested
# packages need, with no package index and no network. Test suites,
# benchmarks, executables and unused internal libraries are cut from each
# .cabal file first (their dependencies would otherwise have to be solvable:
# `vector' has benchmarks that need `tasty'), and so are the build tools the
# toolchain lacks (languages/haskell/cabal.ts). `allow-newer' and `installed'
# for GHC's boot libraries are ghc-wasm-meta's own (its cabal.project.local in
# the input ghc-wasm-meta-haskell).
# Template Haskell (lens uses it) runs through GHC's external interpreter in
# Node.js, so the packages are built shared.
{
  inputs,
  lib,
  pkgs,
  toolchain,
  closure,
  requested,
}:
let
  # The build tools the toolchain has: GHC's own and hsc2hs. Any other
  # `build-tool-depends' entry is cut (a Hackage package ships what alex or
  # happy generate).
  engineTools = [
    "ghc"
    "ghc-pkg"
    "haddock"
    "hpc"
    "hsc2hs"
    "runghc"
  ];

  # One package into the file repository. A package from Hackage has a
  # tarball as its source; a local one, or one built from a repository, a
  # directory. A local package's version is its .cabal file's.
  tarball =
    p:
    let
      version =
        if p.version == null then
          "$(awk 'tolower($1) == \"version:\" { print $2; exit }' ${p.pname}.cabal)"
        else
          p.version;
    in
    ''
      mkdir deps/${p.pname}
      if [ -d ${p.src} ]; then
        cp -r ${p.src}/. deps/${p.pname}
      else
        tar xzf ${p.src} -C deps/${p.pname} --strip-components=1
      fi
      (
        cd deps/${p.pname}
        chmod -R u+w .
        ${p.prepare}
        [ -f ${p.pname}.cabal ] || { echo "${p.pname}: no ${p.pname}.cabal at the root of its sources" >&2; exit 1; }
        version=${version}
        mkdir -p ../../licenses/${p.pname}-$version
        cp LICEN[CS]E* ../../licenses/${p.pname}-$version/ || true
        node ${../../../languages/haskell/cabal.ts} ${p.pname} ${p.pname}.cabal ${lib.concatStringsSep "," engineTools}
        echo $version > ../${p.pname}.version
      )
      pv=${p.pname}-$(cat deps/${p.pname}.version)
      mv deps/${p.pname} deps/$pv
      tar czf repo/$pv.tar.gz -C deps $pv
    '';
  flagLines = lib.concatMapStrings (
    p:
    lib.optionalString (p.flags != [ ]) ''
      package ${p.pname}
        flags: ${
          lib.concatMapStringsSep " " (
            f:
            let
              name = lib.removePrefix "-f" f;
            in
            if lib.hasPrefix "-" name then name else "+${name}"
          ) p.flags
        }
    ''
  ) closure;
in
pkgs.stdenvNoCC.mkDerivation {
  name = "haskell-wasm-packages";
  dontUnpack = true;
  nativeBuildInputs = toolchain.nativeBuildInputs ++ [
    pkgs.gawk
    pkgs.nodejs_24
    pkgs.perl
  ];

  buildPhase = ''
    runHook preBuild
    mkdir deps repo dummy
    ${lib.concatMapStringsSep "\n" tarball closure}

    cat > dummy/dummy.cabal <<EOF
    cabal-version: 3.0
    name: dummy
    version: 0
    build-type: Simple
    library
      build-depends: base, ${lib.concatStringsSep ", " requested}
      default-language: Haskell2010
    EOF
    {
      echo "packages: dummy"
      echo "active-repositories: local"
      echo "repository local"
      echo "  url: file+noindex://$PWD/repo"
      cat <<'EOF'
    ${flagLines}
    EOF
      cat ${inputs.ghc-wasm-meta-haskell}/cabal.project.local
    } > cabal.project

    export HOME=$TMPDIR CABAL_DIR=$TMPDIR/cabal
    mkdir -p $CABAL_DIR
    printf '%s\n' "jobs: $NIX_BUILD_CORES" "shared: True" "library-for-ghci: False" \
      "executable-stripping: False" "library-stripping: False" > $CABAL_DIR/config
    cabal build dummy \
      --with-compiler=wasm32-wasi-ghc --with-hc-pkg=wasm32-wasi-ghc-pkg \
      --with-hsc2hs=wasm32-wasi-hsc2hs
    runHook postBuild
  '';

  installPhase = ''
    store=$(echo $CABAL_DIR/store/ghc-*)
    ghcdir=$(basename $(echo "$(wasm32-wasi-ghc --print-libdir)"/wasm32-wasi-ghc-*))
    mkdir -p $out/conf $out/units $out/so
    for conf in $store/package.db/*.conf; do
      unit=$(basename $conf .conf)
      cp -r $store/$unit/lib $out/units/$unit
      chmod -R u+w $out/units/$unit
      mv $out/units/$unit/*.so $out/so/
      find $out/units/$unit \( -name '*.hi' -o -name '*.a' \) -delete
      # perl reads the new root from the environment: it contains `''${pkgroot}'.
      ROOT="\''${pkgroot}/../lib/$ghcdir" STORE="$store/$unit" perl -0pe '
        s#dynamic-library-dirs:\s*\S+#dynamic-library-dirs: $ENV{ROOT}#;
        s#\Q$ENV{STORE}\E/(lib|share)#$ENV{ROOT}/'$unit'#g' \
        $conf > $out/conf/$unit.conf
    done
    cp -r licenses $out/licenses
  '';
}
