# R for a page, built with Emscripten from R's own sources and webR's small patches.
#
#   source   R's sources with the patches
#   native   the same R for the machine that builds. The R code of its packages (byte code, lazy-load
#            databases, help) is the page's too, as it is no machine's own; and the checks compare with it
#   wasm     R's compiled parts as WebAssembly: its objects as one library (lib/) and the shared libraries
#            of its packages and modules, at their places in R's home (R/)
#   module   R's program, linked with languages/r/playground.c: r.js and r.wasm
{ pkgs, lib }:
let
  version = "4.6.2";
  libs = import ./libs.nix { inherit pkgs lib; };
  fortran = import ./flang.nix { inherit pkgs lib libs; };

  source = pkgs.applyPatches {
    name = "R-${version}";
    src = pkgs.fetchurl {
      url = "https://cran.r-project.org/src/base/R-4/R-${version}.tar.gz";
      hash = "sha256-wpcED2OSsdrG5cDrOYQiz9rt9UCuIgXtua0NEMsQ7gA=";
    };
    patches = [
      ./r-configure.patch
      ./r-page.patch
    ];
    # Only where a patch was made for: no fuzz.
    patchFlags = [
      "-p1"
      "-F0"
    ];
  };

  # What both have: no window, no console, one thread, English.
  common = [
    "--with-x=no"
    "--with-aqua=no"
    "--with-readline=no"
    "--with-tcltk=no"
    "--disable-openmp"
    "--disable-java"
    "--disable-nls"
    "--disable-R-profiling"
    "--with-recommended-packages=no"
    "--with-pcre2"
    "--with-libdeflate-compression=no"
  ];

  # R's manuals, which need LaTeX, as empty files.
  noManuals = ''
    mkdir -p doc
    touch doc/NEWS doc/NEWS.pdf doc/NEWS.rds doc/NEWS.2.rds doc/NEWS.3.rds
  '';

  native = pkgs.stdenv.mkDerivation {
    pname = "R-host";
    inherit version;
    src = source;
    nativeBuildInputs = [
      pkgs.gfortran
      pkgs.perl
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
    env.TZDIR = "${pkgs.tzdata}/share/zoneinfo";
    configurePhase = ''
      runHook preConfigure
      substituteInPlace configure --replace-fail 'emscripten*)
        have_libcurl=no' '*)
        have_libcurl=no'
      mkdir build && cd build
      ${noManuals}
      LIBnn=lib ../configure --prefix=$out ${lib.escapeShellArgs common} --with-cairo=no \
        --enable-R-shlib R_SHELL=${pkgs.runtimeShell}
      # The module of the network needs libcurl, and no package is fetched here.
      sed -i -e 's/^MODULES = internet /MODULES = /' -e 's/^R: Makefile make.internet /R: Makefile /' \
        src/modules/Makefile
      runHook postConfigure
    '';
    buildPhase = ''
      runHook preBuild
      make -j$NIX_BUILD_CORES R
      make docs
      runHook postBuild
    '';
    installPhase = ''
      runHook preInstall
      touch doc/R.1 doc/Rscript.1
      make install
      echo 'TZDIR=${pkgs.tzdata}/share/zoneinfo' >> $out/lib/R/etc/Renviron
      runHook postInstall
    '';
    # `which' is only in R's compiled files, where Nix does not see it.
    postFixup = ''
      mkdir -p $out/nix-support
      echo ${pkgs.which} > $out/nix-support/undetected-runtime-dependencies
    '';
  };

  # What every compilation for the page has (_r/libs.nix says why), and what each shared library of R's is:
  # a side module, which Emscripten's loader links to R when R loads it. -Bsymbolic: its own names are its own.
  # The loader knows functions by name alone, and of two packages with a C function `init' the second one would
  # get the first one's.
  shared = "-sSIDE_MODULE=1 -Wl,-Bsymbolic";
  fortranFlags = "--target=wasm32-unknown-emscripten -O2 -fPIC";
  fortranLibs = "-L${fortran.runtime}/lib -lflang_rt.runtime";

  # R's packages that have compiled code.
  compiled = [
    "graphics"
    "grDevices"
    "grid"
    "methods"
    "parallel"
    "splines"
    "stats"
    "tools"
    "utils"
  ];

  wasm = pkgs.stdenv.mkDerivation {
    pname = "R-wasm";
    inherit version;
    src = source;
    patches = [ ./r-wasm.patch ];
    patchFlags = [
      "-p1"
      "-F0"
    ];
    nativeBuildInputs = [
      pkgs.emscripten
      fortran.flang
      pkgs.perl
      pkgs.pkg-config-unwrapped
      pkgs.python3
      pkgs.which
    ];
    dontFixup = true;
    configurePhase = ''
      runHook preConfigure
      ${libs.useCache}
      export PKG_CONFIG_LIBDIR=${libs.graphics}/lib/pkgconfig:${libs.core}/lib/pkgconfig
      export EM_PKG_CONFIG_PATH=$PKG_CONFIG_LIBDIR
      mkdir build && cd build
      ${noManuals}
      # The answers of tests that would have to run: ICU works, and what Emscripten declares only.
      LIBnn=lib \
      CPPFLAGS="-I${libs.core}/include" \
      CFLAGS="${libs.flags}" CXXFLAGS="${libs.flags}" \
      LDFLAGS="-L${libs.core}/lib ${libs.flags}" \
      MAIN_LDFLAGS="-sMAIN_MODULE=1 -lc++abi" SHLIB_LDFLAGS="${shared}" DYLIB_LDFLAGS="${shared}" \
      FC=${fortran.flang}/bin/flang FFLAGS="${fortranFlags}" FCFLAGS="${fortranFlags}" \
      FCLIBS="${fortranLibs}" \
        emconfigure ../configure --host=wasm32-unknown-emscripten --prefix=/usr \
          ${lib.escapeShellArgs common} --with-cairo --with-static-cairo --with-internal-tzcode \
          --with-internal-iswxxxxx --with-internal-towlower --enable-R-static-lib --disable-BLAS-shlib R_SHELL=/bin/sh \
          ac_cv_have_decl_sigaltstack=no ac_cv_have_decl_wcsftime=no ac_cv_have_decl_getrusage=no \
          ac_cv_have_decl_umask=no r_cv_search_pthread_kill=no r_cv_icu=yes ac_cv_header_arpa_inet_h=no
      grep -q 'define USE_ICU 1' src/include/config.h
      grep -q 'define HAVE_WORKING_CAIRO 1' src/include/config.h
      grep -q 'liconv' Makeconf
      sed -i -e 's/^MODULES = internet /MODULES = /' -e 's/^R: Makefile make.internet /R: Makefile /' \
        src/modules/Makefile
      runHook postConfigure
    '';
    buildPhase = ''
      runHook preBuild
      # A shared library gets R, BLAS and Fortran's runtime from the main module, not a copy of them.
      build() { make -j$NIX_BUILD_CORES FLIBS= BLAS_LIBS= "$@"; }
      cp ../SVN-REVISION .
      for part in etc share src/scripts src/include src/extra src/appl src/nmath; do build -C $part R; done
      build -C src/unix libunix.a
      build -C src/main Makedeps
      build -C src/main libR.a
      # Without a shared BLAS, R's library has BLAS's Fortran 77 files and not these two.
      build -C src/extra/blas blas2.o cmplxblas2.o
      emar rs src/main/libR.a src/extra/blas/{blas2,cmplxblas2}.o
      build -C src/modules R
      for package in ${lib.concatStringsSep " " compiled}; do
        mkdir -p library/$package
        build -C src/library/$package/src Makedeps
        build -C src/library/$package/src
      done
      python3 -I ${./commons.py} $(em-config LLVM_ROOT)/llvm-readobj \
        $(find src/library src/modules -name '*.o') src/main/libR.a
      runHook postBuild
    '';
    installPhase = ''
      runHook preInstall
      mkdir -p $out/lib $out/include $out/R
      cp src/main/libR.a $out/lib/
      cp -r ../src/include/. $out/include/
      cp -r src/include/. $out/include/
      cp -r library etc modules lib share $out/R/
      runHook postInstall
    '';
  };

  # R's program: its objects, with languages/r/playground.c in place of its `main'.
  #
  # The main module exports what R and the C library define, for the shared libraries of packages: so all of
  # R is kept, and of the other libraries only what it uses. DYNAMIC_EXECUTION=0: a page's policy forbids
  # code made from text. AUTO_..._LIBRARIES=0: without OpenGL and OpenAL, which a main module otherwise
  # takes in; they were half of r.js. IMPORTED_MEMORY: the worker gives a memory (languages/r/engine.ts, which
  # names the same sizes). LDSO, GOT and the like are for languages/r/state.ts.
  module =
    pkgs.runCommand "r-module-${version}"
      {
        nativeBuildInputs = [
          pkgs.emscripten
          pkgs.removeReferencesTo
        ];
        passthru.licences = [ ];
      }
      ''
        ${libs.useCache}
        mkdir $out
        emcc ${libs.flags} -DHAVE_CONFIG_H -I${wasm}/include -I${libs.core}/include \
          ${../../../languages/r/playground.c} \
          ${wasm}/lib/libR.a \
          ${fortranLibs} \
          -Wl,--no-whole-archive \
          -L${libs.core}/lib -lpcre2-8 -llzma -lbz2 -lz -liconv -licuuc -licui18n \
          -Wl,--whole-archive -lc++ -lc++abi \
          -Wl,--wrap=R_Parse1Buffer -Wl,--wrap=Rf_PrintValueEnv -Wl,--wrap=R_CleanTempDir -Wl,--wrap=powl \
          -sMAIN_MODULE=1 -sMODULARIZE=1 -sEXPORT_NAME=createR -sENVIRONMENT=worker \
          -sIMPORTED_MEMORY=1 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=2GB -sSTACK_SIZE=8MB \
          -sAUTO_NATIVE_LIBRARIES=0 -sAUTO_JS_LIBRARIES=0 \
          -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sFORCE_FILESYSTEM=1 -sDYNAMIC_EXECUTION=0 \
          -sEXPORTED_RUNTIME_METHODS=ccall,FS,ENV,LDSO,GOT,wasmTable,removeFunction,freeTableIndexes \
          -o $out/r.js
        remove-references-to -t ${wasm} -t ${libs.core} $out/r.wasm
      '';

  # R's own packages of the "recommended" priority, which every R comes with.
  recommended = [
    "boot"
    "class"
    "cluster"
    "codetools"
    "foreign"
    "KernSmooth"
    "lattice"
    "MASS"
    "Matrix"
    "mgcv"
    "nlme"
    "nnet"
    "rpart"
    "spatial"
    "survival"
  ];

  packages = import ./packages.nix {
    inherit pkgs lib;
    r = {
      inherit
        fortran
        libs
        module
        native
        shared
        version
        wasm
        ;
    };
  };

  # R's packages for a page: all but `tcltk', which is about windows.
  own = compiled ++ [
    "base"
    "compiler"
    "datasets"
    "stats4"
  ];

  # The fonts of plots (fonts.conf): Liberation, as wide as Helvetica, Times and Courier, and of DejaVu Sans
  # the Greek letters and signs that plotmath takes from the Symbol font. (Liberation is whole: its licence
  # keeps its name for the font as it is.)
  fonts = pkgs.runCommand "r-fonts" { nativeBuildInputs = [ pkgs.python3Packages.fonttools ]; } ''
    mkdir $out
    cp ${pkgs.liberation_ttf}/share/fonts/truetype/Liberation{Sans,Serif,Mono}-*.ttf $out/
    pyftsubset ${pkgs.dejavu_fonts}/share/fonts/truetype/DejaVuSans.ttf --no-hinting \
      --unicodes=20-7E,A0-FF,192,370-3FF,2000-206F,20AC,2100-214F,2190-22FF,2300-23FF,2500-25FF,2660-2667 \
      --output-file=$out/DejaVuSans.ttf
  '';

  # R's files at their places below /usr, each in the bundle that a worker takes it from when a program
  # asks for it (languages/r/files.ts):
  #   base        what every program may use
  #   graphics    R's device on cairo and its fonts
  #   <package>   a package of the site's; what says that it is there is in `base'
  # Without the help pages, which are as large as R itself.
  bundles =
    chosen:
    pkgs.runCommand "r-bundles-${version}" { nativeBuildInputs = [ pkgs.python3 ]; } ''
      at=lib/R
      package() { # <name> <its directory> <bundle>
        local name=$1 from=$2 to=b/$3/$at/library/$1 file
        mkdir -p $to b/base/$at/library/$name/Meta
        for file in $from/*; do
          case $(basename $file) in
            doc | help | html | libs | tests) ;;
            *) cp -r $file $to/ ;;
          esac
        done
        chmod -R u+w b
        if [ $3 != base ]; then
          mv $to/DESCRIPTION b/base/$at/library/$name/
          mv $to/Meta/package.rds b/base/$at/library/$name/Meta/
        fi
      }
      for name in ${lib.concatStringsSep " " own}; do
        package $name ${native}/lib/R/library/$name base
      done
      for name in ${lib.concatStringsSep " " compiled}; do
        mkdir b/base/$at/library/$name/libs
        cp ${wasm}/R/library/$name/libs/*.so b/base/$at/library/$name/libs/
      done
      # The metrics of Adobe's own fonts, which pdf() and postscript() use; not those of URW's and TeX's.
      (
        cd b/base/$at/library/grDevices
        rm -r fonts
        find afm -type f ! -name 'Courier*' ! -name 'Helvetica*' ! -name 'Times*' ! -name 'Symbol*' \
          ! -name 'ZapfDingbats*' ! -name MustRead.html -delete
      )
      mkdir -p b/graphics/$at/library/grDevices/libs b/graphics/share/fonts
      mv b/base/$at/library/grDevices/libs/cairo.so b/graphics/$at/library/grDevices/libs/
      cp ${fonts}/* b/graphics/share/fonts/

      ${lib.concatMapStringsSep "\n" (p: "package ${p.name} ${p.install} ${p.name}") chosen}
      ${lib.concatMapStringsSep "\n" (p: ''
        if [ -d ${p.install}/libs ]; then cp -r ${p.install}/libs b/${p.name}/$at/library/${p.name}/; fi
      '') chosen}

      mkdir -p b/base/$at/{doc,etc,lib,modules,share}
      cp ${wasm}/R/lib/libRlapack.so b/base/$at/lib/
      cp ${wasm}/R/modules/lapack.so b/base/$at/modules/
      cp ${../../../languages/r/profile.R} b/base/$at/etc/Rprofile.site
      cp ${../../../languages/r/editor.R} b/base/$at/etc/editor.R
      cp ${../../../languages/r/json.R} b/base/$at/etc/json.R
      cp ${native}/lib/R/etc/repositories b/base/$at/etc/
      cat > b/base/$at/etc/Renviron <<'EOF'
      R_PLATFORM=''${R_PLATFORM-'wasm32-unknown-emscripten'}
      R_PAPERSIZE=''${R_PAPERSIZE-'a4'}
      EDITOR=''${EDITOR-vi}
      EOF
      # Not what is for LaTeX and for building packages.
      cp -r ${native}/lib/R/share/{R,Rd,bibliographies,dictionaries,encodings,licenses} b/base/$at/share/
      cp ${native}/lib/R/doc/{AUTHORS,COPYING,COPYRIGHTS,THANKS,KEYWORDS,KEYWORDS.db} b/base/$at/doc/
      cp ${native}/lib/R/COPYING b/base/$at/

      mkdir -p b/base/share/{icu,fontconfig,zoneinfo}
      cp ${libs.icuData}/* b/base/share/icu/
      cp ${./fonts.conf} b/base/share/fontconfig/fonts.conf
      cp -rL ${pkgs.tzdata}/share/zoneinfo/. b/base/share/zoneinfo/
      chmod -R u+w b
      rm -rf b/base/share/zoneinfo/{posix,right,posixrules,tzdata.zi,leapseconds,leap-seconds.list}
      echo ${pkgs.tzdata.version} > b/base/share/zoneinfo/VERSION

      mkdir $out
      python3 -I ${./bundle.py} b $out
    '';

  # What hover and completion show of every package, from its help pages (languages/r/docs.R): for R's own
  # attached packages help.json, for the others docs/<package>.json, which the editor loads with them.
  attached = [
    "base"
    "datasets"
    "graphics"
    "grDevices"
    "methods"
    "stats"
    "utils"
  ];
  docs =
    chosen:
    let
      write =
        names: library: out:
        "${native}/bin/Rscript ${../../../languages/r/docs.R} ${../../../languages/r/json.R} ${out} ${library} ${lib.concatStringsSep " " names}";
    in
    pkgs.runCommand "r-docs-${version}" { nativeBuildInputs = [ pkgs.python3 ]; } ''
      mkdir -p $out/docs
      ${write own "${native}/lib/R/library" "$out/docs"}
      ${lib.concatMapStringsSep "\n" (p: write [ p.name ] "${p.native}/library" "$out/docs") chosen}
      cd $out/docs
      {
        for name in ${lib.concatStringsSep " " attached}; do
          printf '%s"%s":' "''${comma-{}" $name
          cat $name.json
          rm $name.json
          comma=,
        done
        echo '}'
      } > ../help.json
      python3 -I -m json.tool ../help.json > /dev/null
    '';

  # The texts of all licences: `<part>.txt'. What each part of R's is under is in its COPYRIGHTS file.
  # Those of R itself are apart: they are read in the sources of R and LLVM, 2 GB, which a site that adds
  # packages then does without.
  licences =
    chosen:
    pkgs.runCommand "r-licences-${version}" { } ''
      cp -r ${ownLicences} $out
      chmod u+w $out
      ${lib.concatMapStringsSep "\n" (p: "cp ${p.notices} $out/package-${p.name}.txt") chosen}
    '';
  ownLicences =
    pkgs.runCommand "r-own-licences-${version}"
      {
        nativeBuildInputs = [
          pkgs.python3Packages.fonttools
          pkgs.python3
        ];
      }
      ''
        mkdir $out
        cp ${source}/doc/COPYING $out/R-GPL-2.txt
        cp ${source}/share/licenses/GPL-3 $out/R-GPL-3.txt
        cp ${source}/share/licenses/LGPL-2.1 $out/R-LGPL-2.1.txt
        for name in MIT Apache-2.0; do cp ${source}/share/licenses/$name $out/$name.txt; done
        cp ${source}/doc/COPYRIGHTS $out/R-COPYRIGHTS.txt
        cp ${source}/src/library/stats/COPYRIGHTS.modreg $out/R-stats-modreg.txt
        cp ${source}/src/library/stats/COPYRIGHTS.portsrc $out/R-stats-portsrc.txt
        cp ${source}/src/extra/tre/LICENSE $out/R-tre.txt
        cp ${source}/src/library/grDevices/inst/afm/MustRead.html $out/R-afm.html
        for file in ${libs.core} ${libs.graphics}; do
          for text in $file/*.LICENSE; do cat $text > $out/$(basename $text .LICENSE).txt; done
        done
        cp ${fortran.src}/flang-rt/LICENSE.TXT $out/llvm.txt
        cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.txt
        cp ${pkgs.emscripten}/share/emscripten/system/lib/libc/musl/COPYRIGHT $out/musl.txt
        cp ${pkgs.liberation_ttf.src}/LICENSE $out/liberation.txt
        # The font names its licence itself.
        ttx -q -t name -o dejavu.ttx ${pkgs.dejavu_fonts}/share/fonts/truetype/DejaVuSans.ttf
        python3 -I ${./font-licence.py} dejavu.ttx > $out/dejavu.txt
      '';

  # What modules/languages/r.nix takes.
  result = {
    inherit (packages) resolve;
    inherit
      attached
      bundles
      docs
      fonts
      fortran
      libs
      licences
      native
      own
      recommended
      source
      version
      wasm
      ;
    module = module // {
      r = result;
    };
  };
in
result
