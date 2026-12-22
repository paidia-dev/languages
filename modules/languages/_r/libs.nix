# The C and C++ libraries that R links, built with Emscripten as static libraries (_r/r.nix):
#
#   core      for R itself: zlib, bzip2, liblzma, PCRE2, GNU libiconv, ICU
#   graphics  for its cairo device, which draws the plots: cairo, pixman, FreeType, Fontconfig, Expat,
#             libpng (and zlib)
#   icuData   ICU's data cut to what sorting text needs (`icudt<n>l.dat')
#
# All from nixpkgs' sources and versions. Position-independent, as R loads its parts as WebAssembly side
# modules; setjmp and longjmp by WebAssembly's exceptions, as in R (_r/r.nix).
{ pkgs, lib }:
let
  inherit (pkgs) emscripten;

  flags = "-O2 -fPIC -fwasm-exceptions -sSUPPORT_LONGJMP=wasm";

  # Emscripten's own libraries in the variants that these flags ask for, compiled once.
  emCache = pkgs.runCommand "emscripten-cache-r" { nativeBuildInputs = [ emscripten ]; } ''
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    cp -r ${emscripten}/share/emscripten/cache $EM_CACHE
    chmod -R u+w $EM_CACHE
    echo 'int main() { return 0; }' > a.c
    cp a.c b.cpp
    emcc ${flags} a.c -o a.js
    em++ ${flags} b.cpp -o b.js
    EMCC_FORCE_STDLIBS=1 em++ ${flags} -sMAIN_MODULE=1 b.cpp -o c.js
    emcc ${flags} -sSIDE_MODULE=1 a.c -o a.so
    cp -r $EM_CACHE $out
  '';
  useCache = ''
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    cp -r ${emCache} $EM_CACHE
    chmod -R u+w $EM_CACHE
  '';

  # A static library built by `script' into $out (include/, lib/), with its licence as
  # $out/<name>.LICENSE. pkg-config finds `deps' and nothing of the system's.
  library =
    name: args: script:
    pkgs.stdenv.mkDerivation (
      {
        name = "${name}-wasm";
        dontConfigure = true;
        dontInstall = true;
        dontFixup = true;
        buildPhase = ''
          runHook preBuild
          ${useCache}
          export CFLAGS="${flags}" CXXFLAGS="${flags}"
          export PKG_CONFIG_LIBDIR=${lib.concatMapStringsSep ":" (d: "${d}/lib/pkgconfig") (args.deps or [ ])}
          export EM_PKG_CONFIG_PATH=$PKG_CONFIG_LIBDIR
          ${script}
          runHook postBuild
        '';
      }
      // removeAttrs args [ "deps" ]
      // {
        nativeBuildInputs = [
          emscripten
          pkgs.cmake
          pkgs.meson
          pkgs.ninja
          # Unwrapped: nixpkgs' wrapper replaces PKG_CONFIG_PATH.
          pkgs.pkg-config-unwrapped
          pkgs.python3
        ]
        ++ args.nativeBuildInputs or [ ];
      }
    );

  configure = "emconfigure ./configure --host=wasm32-unknown-emscripten --prefix=$out --enable-static --disable-shared";
  cmake = "emcmake cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX=$out -DCMAKE_INSTALL_LIBDIR=lib -DBUILD_SHARED_LIBS=OFF";

  # Meson reads the compiler from a file.
  mesonFlags = "[${lib.concatMapStringsSep ", " (f: "'${f}'") (lib.splitString " " flags)}]";
  cross = pkgs.writeText "emscripten.cross" ''
    [binaries]
    c = 'emcc'
    cpp = 'em++'
    ar = 'emar'
    ranlib = 'emranlib'
    strip = 'emstrip'
    pkg-config = 'pkg-config'

    [built-in options]
    c_args = ${mesonFlags}
    cpp_args = ${mesonFlags}
    default_library = 'static'

    [properties]
    needs_exe_wrapper = true
    # Meson cannot run a program for this machine to ask.
    growing_stack = false
    pkg_config_libdir = '@PKG@'
    ipc_rmid_deferred_release = false

    [host_machine]
    system = 'emscripten'
    cpu_family = 'wasm32'
    cpu = 'wasm32'
    endian = 'little'
  '';
  meson = options: ''
    patchShebangs .
    substitute ${cross} cross.ini --replace-fail @PKG@ "$PKG_CONFIG_LIBDIR"
    meson setup build --cross-file cross.ini --prefix=$out --libdir=lib \
      --buildtype=plain --wrap-mode=nofallback ${options}
    # One thread: Meson asks for threads wherever a library may be used by more.
    sed -i 's/ -l\?pthread\b//g' build/build.ninja
    ninja -C build -j$NIX_BUILD_CORES
    # The library alone, not what would go to /etc and /var.
    meson install -C build --no-rebuild --tags devel
  '';

  zlib = library "zlib" { inherit (pkgs.zlib) src; } ''
    ${cmake} -DZLIB_BUILD_SHARED=OFF -DZLIB_BUILD_TESTING=OFF
    ninja -C build -j$NIX_BUILD_CORES install
    cp LICENSE $out/zlib.LICENSE
  '';

  bzip2 = library "bzip2" { inherit (pkgs.bzip2) src; } ''
    for f in blocksort huffman crctable randtable compress decompress bzlib; do
      emcc $CFLAGS -D_FILE_OFFSET_BITS=64 -c $f.c -o $f.o
    done
    mkdir -p $out/lib $out/include
    emar rcs $out/lib/libbz2.a *.o
    cp bzlib.h $out/include/
    cp LICENSE $out/bzip2.LICENSE
  '';

  # The library alone, which is 0BSD; its programs have other licences.
  xz = library "xz" { inherit (pkgs.xz) src; } ''
    ${configure} --enable-threads=no --disable-nls --disable-doc \
      --disable-{xz,xzdec,lzmadec,lzmainfo,lzma-links,scripts}
    emmake make -j$NIX_BUILD_CORES install
    cp COPYING.0BSD $out/xz.LICENSE
  '';

  pcre2 = library "pcre2" { inherit (pkgs.pcre2) src; } ''
    ${configure} --disable-jit
    emmake make -j$NIX_BUILD_CORES libpcre2-8.la
    emmake make install-libLTLIBRARIES install-includeHEADERS install-nodist_includeHEADERS install-pkgconfigDATA
    cp LICENCE.md $out/pcre2.LICENSE
  '';

  # GNU's converters, and only the library (its program is under the GPL). The C library's own write `*'
  # for a character the target has not, and R hears nothing of it.
  libiconv = library "libiconv" { inherit (pkgs.libiconvReal) src; } ''
    ${configure} --disable-nls
    emmake make lib/localcharset.h
    emmake make -C lib -j$NIX_BUILD_CORES install-lib libdir=$out/lib includedir=$out/include
    install -Dm644 include/iconv.h.inst $out/include/iconv.h
    # Its terms with its copyright, which only its files hold, and its source's place.
    {
      printf 'GNU libiconv %s, its library alone, unchanged. Source:\n%s\n\n' ${pkgs.libiconvReal.version} \
        https://ftp.gnu.org/gnu/libiconv/libiconv-${pkgs.libiconvReal.version}.tar.gz
      sed -n '2,/^ [*][/]/s/^ [*] \{0,1\}//p' lib/iconv.c | sed '$d'
      printf '\n'
      cat COPYING.LIB
    } > $out/libiconv.LICENSE
    grep -q 'Copyright (C) .* Free Software Foundation' $out/libiconv.LICENSE
  '';

  # ICU's sorting. Its own build would run its programs, so its sources are compiled directly, as
  # Emscripten's port of ICU does. The data comes as a file (`icuData').
  icu = library "icu" { inherit (pkgs.icu) src; } ''
    cd source
    mkdir -p objects $out/lib $out/include
    compile() {
      em++ $CXXFLAGS -fvisibility=hidden -std=c++17 -DU_STATIC_IMPLEMENTATION -DU_COMMON_IMPLEMENTATION -DU_I18N_IMPLEMENTATION \
        -DUCONFIG_NO_SERVICE=1 -DU_HAVE_MMAP=0 -Icommon -Ii18n -c "$1" -o "objects/$(basename "$1" .cpp).o"
    }
    export -f compile
    ls common/*.cpp i18n/*.cpp stubdata/stubdata.cpp | xargs -P $NIX_BUILD_CORES -I{} bash -c 'compile {}'
    # R links the two libraries that ICU's own build makes; here one holds all.
    emar rcs $out/lib/libicuuc.a objects/*.o
    emar rcs $out/lib/libicui18n.a objects/stubdata.o
    cp -r common/unicode i18n/unicode $out/include/
    cp ../LICENSE $out/icu.LICENSE
  '';

  icuData =
    pkgs.runCommand "icu-collation-data"
      {
        nativeBuildInputs = [ pkgs.icu.dev ];
        inherit (pkgs.icu) src;
      }
      ''
        tar xzf $src
        cd icu/source/data/in
        data=$(basename icudt*l.dat)
        icupkg -l $data > all
        # The root order of Unicode and those of the languages that differ from it, and the names of locales
        # that lead there.
        grep -E '^(coll/.*\.(res|icu)|root\.res|res_index\.res|pool\.res|supplementalData\.res|likelySubtags\.res|keyTypeData\.res)$' all > keep
        grep -vxFf keep all > drop.txt
        mkdir $out
        icupkg -r drop.txt $data $out/$data
      '';

  libpng = library "libpng" { inherit (pkgs.libpng) src; } ''
    ${configure} --disable-tools --disable-tests CPPFLAGS=-I${zlib}/include LDFLAGS=-L${zlib}/lib
    emmake make -j$NIX_BUILD_CORES install
    cp LICENSE $out/libpng.LICENSE
  '';

  expat = library "expat" { inherit (pkgs.expat) src; } ''
    ${configure} --without-{xmlwf,examples,tests,docbook}
    emmake make -j$NIX_BUILD_CORES install
    cp COPYING $out/expat.LICENSE
  '';

  freetype = library "freetype" { inherit (pkgs.freetype) src; } ''
    ${cmake} -DFT_DISABLE_{ZLIB,BZIP2,PNG,HARFBUZZ,BROTLI}=TRUE
    ninja -C build -j$NIX_BUILD_CORES install
    cp docs/FTL.TXT $out/freetype.LICENSE
  '';

  fontconfig =
    library "fontconfig"
      {
        inherit (pkgs.fontconfig) src;
        deps = [
          freetype
          expat
        ];
        nativeBuildInputs = [ pkgs.gperf ];
      }
      ''
        ${meson "-Ddoc=disabled -Dtests=disabled -Dtools=disabled -Dcache-build=disabled -Dnls=disabled -Diconv=disabled -Dxml-backend=expat --sysconfdir=/etc --localstatedir=/var -Ddefault-fonts-dirs=/usr/share/fonts -Dadditional-fonts-dirs=no"}
        cp COPYING $out/fontconfig.LICENSE
      '';

  pixman = library "pixman" { inherit (pkgs.pixman) src; } ''
    ${meson "-Dtests=disabled -Ddemos=disabled -Dgtk=disabled -Dlibpng=disabled -Dopenmp=disabled"}
    cp COPYING $out/pixman.LICENSE
  '';

  cairo =
    library "cairo"
      {
        inherit (pkgs.cairo) src;
        deps = [
          fontconfig
          freetype
          expat
          libpng
          pixman
          zlib
        ];
      }
      ''
        substituteInPlace meson.build --replace-fail "subdir('util')" ""
        ${meson "-Dfontconfig=enabled -Dfreetype=enabled -Dpng=enabled -Dzlib=enabled -Dxlib=disabled -Dxcb=disabled -Dquartz=disabled -Ddwrite=disabled -Dtee=disabled -Dglib=disabled -Dspectre=disabled -Dlzo=disabled -Dsymbol-lookup=disabled -Dtests=disabled -Dgtk_doc=false"}
        cp COPYING-LGPL-2.1 $out/cairo.LICENSE
      '';

  join =
    name: paths:
    pkgs.symlinkJoin {
      name = "r-libraries-${name}";
      inherit paths;
      # What Meson writes for programs with threads.
      postBuild = ''
        for file in $out/lib/pkgconfig/*.pc; do
          sed 's/ -pthread\b//g; s/ -sPTHREAD_POOL_SIZE=4\b//g' $file > plain
          rm $file
          mv plain $file
        done
      '';
    };
in
{
  inherit
    icuData
    flags
    emCache
    useCache
    zlib
    bzip2
    xz
    pcre2
    libiconv
    icu
    libpng
    expat
    freetype
    fontconfig
    pixman
    cairo
    ;
  core = join "core" [
    zlib
    bzip2
    xz
    pcre2
    libiconv
    icu
  ];
  graphics = join "graphics" [
    cairo
    pixman
    freetype
    fontconfig
    expat
    libpng
    zlib
  ];
}
