# The BEAM, OTP's own virtual machine, for the browser: Popcorn's port of it
# (Software Mansion), built from OTP's source with Popcorn's patches by the steps of
# its scripts/build-beam.sh (`release', without OpenSSL). Its script clones and
# commits with git as it goes, so the steps are written out here; every flag is its.
#
#   $out/beam.wasm, $out/beam.emu.mjs   the emulator, as Emscripten writes it: an ES
#                                       module whose schedulers are worker threads
#   $out/lib/<app>/ebin                 kernel, stdlib and compiler, with their .app
#   $out/bin/vm.boot                    a boot script that starts kernel and stdlib
#   $out/LICENSE, $out/popcorn.LICENSE  OTP's licence and Popcorn's (both Apache-2.0)
{
  pkgs,
  popcorn,
  otp,
  erlang,
}:
let
  linkFlags = [
    "-sUSE_PTHREADS=1"
    "-sPTHREAD_POOL_SIZE=8"
    "-sPROXY_TO_PTHREAD=1"
    "-sENVIRONMENT=worker"
    "-sEXPORT_ES6=1"
    "-sINITIAL_MEMORY=64MB"
    "-sMAXIMUM_MEMORY=2GB"
    "-sALLOW_MEMORY_GROWTH=1"
    "-sINCOMING_MODULE_JS_API=arguments,wasmMemory,preRun,print,printErr,onExit,onAbort,locateFile"
    "-sEXPORTED_RUNTIME_METHODS=ENV,HEAPU8,ccall,stringToNewUTF8,lengthBytesUTF8,FS_mkdirTree,FS_createDataFile"
    "-sEXPORTED_FUNCTIONS=['_main','_malloc','_free']"
    "-sFORCE_FILESYSTEM=1"
    "-sEXIT_RUNTIME=1"
    "-sMALLOC=emmalloc"
    "-sASSERTIONS=0"
    "--js-library ${popcorn}/popcorn/emscripten/monotonic-clock.js"
    "--js-library ${popcorn}/popcorn/emscripten/mailbox.js"
    "-Oz"
    "--closure 1"
  ];
  configureFlags = [
    "--host=wasm32-unknown-emscripten"
    "--prefix=/otp"
    "--disable-jit"
    "--disable-sctp"
    "--disable-kernel-poll"
    "--disable-security-hardening-flags"
    "--without-termcap"
    "--without-dynamic-trace"
    "--disable-vm-probes"
    "--without-threadnames"
    "--enable-builtin-zlib"
    "--disable-esock"
    "--disable-largefile"
    "--without-javac"
    "--without-crypto"
    "--without-asn1"
    "--without-ssl"
  ]
  ++ map (app: "--without-${app}") [
    "common_test"
    "diameter"
    "edoc"
    "eldap"
    "eunit"
    "ftp"
    "jinterface"
    "reltool"
    "snmp"
    "tftp"
    "tools"
    "wx"
    "debugger"
    "dialyzer"
    "et"
    "megaco"
    "observer"
    "odbc"
    "os_mon"
    "parsetools"
    "ssh"
    "mnesia"
    "xmerl"
    "runtime_tools"
  ];
in
pkgs.stdenv.mkDerivation {
  pname = "popcorn-beam";
  version = pkgs.lib.fileContents "${otp}/OTP_VERSION";
  src = otp;

  nativeBuildInputs = [
    pkgs.autoconf
    pkgs.emscripten
    pkgs.perl
    pkgs.m4
    erlang
  ];

  prePatch = ''
    # OTP and Popcorn are pinned apart: a change of the source around a patch is an error.
    for p in ${popcorn}/popcorn/patches/*.patch; do
      patch -p1 -F0 --no-backup-if-mismatch < "$p"
    done
    patchShebangs .
    # The configure scripts are made again, with the autoconf nixpkgs has.
    substituteInPlace otp_build \
      --replace-fail "USE_AUTOCONF_VERSION=2.72" "USE_AUTOCONF_VERSION=${pkgs.autoconf.version}"
    # Popcorn's change to `prim_tty' (elixir/patches/kernel/prim_tty.erl), which its
    # packager makes in the compiled module: no terminal is asked what it can do.
    substituteInPlace lib/kernel/src/prim_tty.erl --replace-fail \
      "init(State, {unix,_}) ->" "init(State, {unix, _}) -> State;
    init(State, terminal) ->"
  '';

  dontConfigure = true;
  enableParallelBuilding = true;

  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache ERL_TOP=$PWD LANG=C.UTF-8
    jobs=''${NIX_BUILD_CORES:-1}
    preloaded() {
      for m in wasm erl_init prim_inet; do
        "$1" +deterministic -I lib/kernel/src -I lib/kernel/include \
          -o erts/preloaded/ebin erts/preloaded/src/$m.erl
      done
    }

    ./otp_build update_configure --no-commit
    # The bootstrap: OTP's compiler for the machine that builds.
    preloaded erlc
    ./configure --enable-bootstrap-only
    make -j$jobs
    preloaded bootstrap/bin/erlc

    export CFLAGS="-Os -flto -pthread" LDFLAGS="-pthread -flto"
    export ac_cv_func_pthread_create=yes ac_cv_header_pthread_h=yes \
      ac_cv_sizeof_short=2 ac_cv_sizeof_int=4 ac_cv_sizeof_long=4 \
      ac_cv_sizeof_long_long=8 ac_cv_sizeof_void_p=4 ac_cv_c_bigendian=no
    emconfigure ./configure --build="$(make/autoconf/config.guess)" \
      ${pkgs.lib.concatStringsSep " " configureFlags}

    export EXTRA_EMCC_LINK_FLAGS="${pkgs.lib.concatStringsSep " " linkFlags} \
      --pre-js $PWD/erts/emulator/js_bridge/beam-bridge.pre.js \
      --js-library $PWD/erts/emulator/js_bridge/js_bridge.js"
    emmake make -C erts/lib_src TARGET=wasm32-unknown-emscripten
    emmake make TARGET=wasm32-unknown-emscripten DEXPORT= -j$jobs
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p $out/bin
    b=bin/wasm32-unknown-emscripten
    cp $b/beam.wasm $out/
    sed 's/"beam\.emu"/"beam.emu.mjs"/g' $b/beam.emu > $out/beam.emu.mjs
    for app in kernel stdlib compiler; do
      mkdir -p $out/lib/$app/ebin
      cp lib/$app/ebin/*.{beam,app} $out/lib/$app/ebin/
    done
    cp bootstrap/bin/no_dot_erlang.boot $out/bin/vm.boot
    cp LICENSE.txt $out/LICENSE
    cp ${popcorn}/LICENSE $out/popcorn.LICENSE
    runHook postInstall
  '';

  dontFixup = true;
}
