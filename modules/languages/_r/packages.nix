# R's packages for a page: published ones by their names in nixpkgs' `rPackages', and a site's own.
#
#   resolve names sources   the packages with all they need, each after what it needs:
#                           [ { name, version, licence, own, asked, all, native, install, notices } ]
#
# `own' is one of the site's own, `asked' one that the site named, `all' the names of the package and of
# what it needs. `licence' is an SPDX expression (./licences.nix) and `notices' a file with what its source
# says of licences. `native' is the package in the native R, `wasm' its compiled part and
# `install' what a page gets. Its R code is what the native R makes of it (./r.nix), and its
# compiled part, if it has one, is WebAssembly. One that does not build, or that calls what a page has not,
# stops the build and says so.
{
  pkgs,
  lib,
  r,
}:
let
  inherit (r) libs fortran;

  # R's own packages, which are always there.
  base = [
    "base"
    "compiler"
    "datasets"
    "graphics"
    "grDevices"
    "grid"
    "methods"
    "parallel"
    "splines"
    "stats"
    "stats4"
    "tcltk"
    "tools"
    "utils"
  ];

  # nixpkgs names a package `data_table' that R names `data.table'.
  attribute = lib.replaceStrings [ "." ] [ "_" ];

  # An SPDX expression: ours, or what the package's metadata names, or a name of its own.
  known = import ./licences.nix;
  licenceOf =
    pname: named:
    let
      name = lib.replaceStrings [ "_" ] [ "." ] pname;
      ids = map (l: l.spdxId or "LicenseRef-${name}") (lib.toList named);
    in
    known.${name} or (
      if named == null then
        "LicenseRef-${name}"
      else if lib.length ids > 1 then
        "(${lib.concatStringsSep " OR " ids})"
      else
        lib.head ids
    );

  # A package of nixpkgs' `rPackages', or one made with its `buildRPackage'.
  published =
    package:
    let
      found =
        if lib.isString package then
          pkgs.rPackages.${attribute package}
          or (throw "r: nixpkgs has no R package `${package}' (rPackages)")
        else
          package;
    in
    {
      name = lib.replaceStrings [ "_" ] [ "." ] found.pname;
      inherit (found) version src;
      licence = licenceOf (found.pname) (found.meta.license or null);
      own = false;
      needs = map published (lib.filter (p: p ? pname && p ? src) found.propagatedBuildInputs);
    };

  # The fields of a DESCRIPTION file, those that name packages as lists.
  description =
    name: path:
    let
      lines = lib.splitString "\n" (builtins.readFile (path + "/DESCRIPTION"));
      # A line that begins with a space goes on with the field before it.
      joined = lib.foldl' (
        fields: line:
        let
          field = builtins.match "([A-Za-z@/]+):[ \t]*(.*)" line;
        in
        if field != null then
          fields
          ++ [
            {
              name = lib.elemAt field 0;
              value = lib.elemAt field 1;
            }
          ]
        else if fields == [ ] || line == "" then
          fields
        else
          lib.init fields ++ [ (lib.last fields // { value = "${(lib.last fields).value} ${line}"; }) ]
      ) [ ] lines;
      fields = lib.listToAttrs joined;
      named =
        field:
        lib.filter (p: p != "" && p != "R" && !lib.elem p base) (
          map (p: lib.head (builtins.match "[ \t]*([A-Za-z0-9.]*).*" p)) (
            lib.splitString "," (fields.${field} or "")
          )
        );
    in
    if !builtins.pathExists (path + "/DESCRIPTION") then
      throw "r: `sources.${name}' is not an R package: it has no DESCRIPTION file"
    else if fields.Package or name != name then
      throw "r: `sources.${name}' is the package `${fields.Package}': use its name"
    else
      {
        version = fields.Version or "0.0.0";
        needs = lib.unique (named "Depends" ++ named "Imports" ++ named "LinkingTo");
      };

  # R's variables for a compiler (Makeconf), for a package's compiled part.
  makevars = pkgs.writeText "Makevars" ''
    CC = emcc
    CFLAGS = ${libs.flags}
    CXX = em++
    CXX11 = em++
    CXX14 = em++
    CXX17 = em++
    CXX20 = em++
    CXX23 = em++
    CXXFLAGS = ${libs.flags}
    CXX11FLAGS = ${libs.flags}
    CXX14FLAGS = ${libs.flags}
    CXX17FLAGS = ${libs.flags}
    CXX20FLAGS = ${libs.flags}
    CXX23FLAGS = ${libs.flags}
    CPICFLAGS =
    CXXPICFLAGS =
    CXX11PICFLAGS =
    CXX14PICFLAGS =
    CXX17PICFLAGS =
    CXX20PICFLAGS =
    CXX23PICFLAGS =
    FC = flang
    FFLAGS = --target=wasm32-unknown-emscripten -O2 -fPIC
    FCFLAGS = --target=wasm32-unknown-emscripten -O2 -fPIC
    FPICFLAGS =
    AR = emar
    RANLIB = emranlib
    CPPFLAGS = -I${libs.core}/include
    override SHLIB_LINK = em++ ${r.shared} ${libs.flags}
    override DYLIB_LINK = em++ ${r.shared} ${libs.flags}
    override SHLIB_CXXLD = em++
    override ALL_LIBS = $(PKG_LIBS) $(SHLIB_LIBADD)
    # What R's program has already.
    override FLIBS =
    override FCLIBS =
    override BLAS_LIBS =
    override LAPACK_LIBS = -L${r.wasm}/R/lib -lRlapack
    override LIBR =
    override LIBINTL =
    override STRIP_STATIC_LIB = true
    override STRIP_SHARED_LIB = true
  '';

  # The packages that `packages' need, by name, themselves too.
  closure =
    packages:
    lib.concatMap (p: p.all) (
      builtins.genericClosure {
        startSet = map (p: {
          key = p.name;
          all = [ p ];
        }) packages;
        operator =
          { all, ... }:
          map (p: {
            key = p.name;
            all = [ p ];
          }) (lib.head all).needs;
      }
    );

  build =
    package:
    let
      libraries = lib.concatMapStringsSep ":" (p: "${(build p).native}/library") (
        lib.filter (p: p.name != package.name) (closure [ package ])
      );
      common = {
        inherit (package) version src;
        dontConfigure = true;
        dontFixup = true;
        R_LIBS = libraries;
        HOME = "/build";
      };
      failed = why: ''
        {
          echo "r: the package \`${package.name}' ${why}" >&2
          exit 1
        }
      '';
      native = pkgs.stdenv.mkDerivation (
        common
        // {
          pname = "r-${package.name}-native";
          nativeBuildInputs = [
            r.native
            pkgs.gfortran
            pkgs.pkg-config
            pkgs.which
          ];
          buildInputs = [
            pkgs.bzip2
            pkgs.icu
            pkgs.pcre2
            pkgs.xz
            pkgs.zlib
          ];
          installPhase = ''
            mkdir -p $out/library
            patchShebangs .
            R CMD INSTALL --no-staged-install --no-html -l $out/library . ||
              ${failed "does not install in R ${r.version}: the reason is above."}
          '';
        }
      );
      wasm = pkgs.stdenvNoCC.mkDerivation (
        common
        // {
          pname = "r-${package.name}-wasm";
          nativeBuildInputs = [
            r.native
            fortran.flang
            pkgs.emscripten
            pkgs.which
            pkgs.python3
          ];
          installPhase = ''
            mkdir $out
            if [ -d src ]; then
              ${libs.useCache}
              patchShebangs .
              mkdir -p $TMPDIR/library
              cp -r ${native}/library/${package.name} $TMPDIR/library/
              chmod -R u+w $TMPDIR/library
              rm -rf $TMPDIR/library/${package.name}/libs
              R_MAKEVARS_USER=${makevars} MAKEFLAGS=-j$NIX_BUILD_CORES \
                R CMD INSTALL --libs-only --no-test-load --no-staged-install -l $TMPDIR/library . ||
                ${failed "does not compile for the browser: the reason is above."}
              python3 -I ${./commons.py} $(em-config LLVM_ROOT)/llvm-readobj $(find src -name '*.o') ||
                ${failed "has Fortran that does not compile for the browser: the reason is above."}
              cp $TMPDIR/library/${package.name}/libs/*.so $out/
              python3 -I ${./imports.py} ${pkgs.emscripten}/share/emscripten ${r.module} \
                ${r.wasm}/R/lib/libRlapack.so -- $out/*.so ||
                ${failed "calls what a page has not: its functions are above."}
            fi
          '';
        }
      );
    in
    {
      inherit native wasm;
      notices = pkgs.stdenvNoCC.mkDerivation {
        pname = "r-${package.name}-notices";
        inherit (package) version src;
        dontConfigure = true;
        dontBuild = true;
        dontFixup = true;
        installPhase = "${pkgs.python3}/bin/python3 -I ${./notices.py} . > $out";
      };
      install = pkgs.runCommand "r-${package.name}-${package.version}" { } ''
        mkdir $out
        cp -r ${native}/library/${package.name}/. $out/
        chmod -R u+w $out
        rm -rf $out/libs $out/html
        if [ -n "$(ls ${wasm})" ]; then
          mkdir $out/libs
          cp ${wasm}/*.so $out/libs/
        fi
      '';
    };
in
{
  resolve =
    names: sources:
    let
      asked = map published names;
      mine = lib.mapAttrs (
        name: path:
        let
          about = description name path;
        in
        {
          inherit name;
          inherit (about) version;
          src = lib.cleanSource path;
          licence = "LicenseRef-${name}";
          own = true;
          needs = map (p: mine.${p} or (published p)) about.needs;
        }
      ) sources;
      all = closure (asked ++ lib.attrValues mine);
      ordered = lib.toposort (a: b: lib.any (p: p.name == a.name) b.needs) all;
    in
    map
      (
        package:
        package
        // {
          inherit (build package)
            install
            native
            notices
            wasm
            ;
          asked = package.own || lib.any (p: p.name == package.name) asked;
          all = map (p: p.name) (closure [ package ]);
        }
      )
      (
        ordered.result or (throw "r: these packages need each other: ${
          lib.concatMapStringsSep ", " (p: p.name) ordered.cycle
        }")
      );
}
