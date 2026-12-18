# Lean's WebAssembly toolchain, for the browser variants of the Lean package (a helper of
# modules/languages/lean.nix; docs/plan.md L23). Not a variant yet: derivations only, which
# `check` evaluates but never builds; the browser variant's work starts by rebuilding them.
#
#   import ./_lean/wasm.nix { inherit pkgs; }  ->  { lean-i686, lean-wasm }
#
#   lean-i686  Lean 4.37.1 built for i686, natively. Its library (Init, Std, Lean, Lake) is
#              written as 32-bit `.olean` files, the layout a wasm32 Lean reads: an `.olean`'s
#              layout follows the pointer size, so a 64-bit Lean cannot write them. Built as
#              upstream's WebAssembly job builds its 32-bit stage 0 (lean4#16135): SSE floats
#              (x87's extended precision would change Float), no mimalloc;
#              and Lean's own big numbers, not GMP's, as the wasm build has: the choice changes the
#              `.olean` format.
#   lean-wasm  Lean's own Emscripten build (`-pthread`, wasm exceptions, LTO: upstream's
#              `EMSCRIPTEN_SETTINGS`), as stage 1 of Lean's CMake on lean-i686 as the stage before
#              (`STAGE1_PREV_STAGE`): `bin/lean.js` and `bin/lean.wasm`, and the 32-bit library
#              lean-i686 wrote for it (what Lean reads: `.olean` and its parts, `.ir`, `.ilean`).
#              Run it as `node --stack-size=8192 bin/lean.js` from under /home or /tmp, the
#              directories its Node driver mounts. Changes to upstream's build:
#              - libuv's source from nixpkgs (the version Lean pins) where CMake would clone it,
#                with `_GNU_SOURCE` (Emscripten declares `pthread_setname_np` only under it);
#              - `renameIfNew` without `renameat2` (emscripten-rename.patch, as lean4#16135);
#              - Lake given Emscripten's archiver (lean4#16135), and only Init, Std and Lean to
#                build, the libraries `lean` links;
#              - linked as C++ (`DEFAULT_TO_CXX`): `emcc` links no C++ library otherwise, and
#                Lean's `-lstdc++` names none there;
#              - `main` on a pthread (`PROXY_TO_PTHREAD`), and the JavaScript that reaches the
#                file system and the environment run on the main thread
#                (emscripten-main-thread.patch): else `lean` waits for a thread whose Worker
#                never starts, as the main thread that would start it is the one waiting;
#              - no `EXPORT_ALL`: it copies the JavaScript runtime onto `Module` as `lean.js`
#                loads, the heap views too, which a pthread's Worker does not have yet; `lean`
#                keeps `MAIN_MODULE`, the exports a side module links against. A browser build
#                that calls `FS` or another runtime method names it in
#                `EXPORTED_RUNTIME_METHODS`;
#              - 8 GiB for emcc's JavaScript passes (lean4#16135).
{ pkgs }:
let
  toolchain-i686 = import ./toolchain.nix { pkgs = pkgs.pkgsi686Linux; };

  lean-i686 = toolchain-i686.lean.overrideAttrs (old: {
    pname = "lean4-i686";
    cmakeFlags = old.cmakeFlags ++ [
      (pkgs.lib.cmakeBool "USE_MIMALLOC" false)
      "-DUSE_GMP=OFF"
    ];
    # Every C and C++ compile, Lean's emitted C included: SSE, never x87.
    env = (old.env or { }) // {
      NIX_CFLAGS_COMPILE = "-msse2 -mfpmath=sse";
      # In a 32-bit process, a module that imports all of `Lean` (LeanExport) has no room left
      # for 8 MiB thread stacks ("failed to create thread"); 4 MiB ones build every module.
      # Only the build's own Lean runs take these; the installed Lean keeps its defaults.
      LEAN_NUM_THREADS = "4";
      LEAN_STACK_SIZE_KB = "4096";
    };
  });
  toolchain = import ./toolchain.nix { inherit pkgs; };
  inherit (pkgs) emscripten;

  lean-wasm = pkgs.stdenv.mkDerivation {
    pname = "lean4-wasm";
    inherit (toolchain) version src;
    patches = [
      ./emscripten-rename.patch
      ./emscripten-main-thread.patch
    ];
    nativeBuildInputs = [
      pkgs.cmake
      emscripten
      pkgs.python3
      pkgs.nodejs_24
    ];
    postPatch = ''
      patchShebangs src/bin
      substituteInPlace src/CMakeLists.txt \
        --replace-fail 'GIT_REPOSITORY https://github.com/libuv/libuv' 'URL ${pkgs.libuv.src}' \
        --replace-fail 'GIT_TAG v1.53.0' "" \
        --replace-fail 'PATCH_COMMAND git reset --hard HEAD && printf "''${LIBUV_PATCH}" > patch.diff && git apply patch.diff' \
          'PATCH_COMMAND printf "''${LIBUV_PATCH}" > patch.diff && patch -p1 -i patch.diff' \
        --replace-fail $'DEPENDS Init_shared leancpp\n' $'DEPENDS Init_shared leancpp leanshell\n' \
        --replace-fail 'set(LIBUV_EMSCRIPTEN_FLAGS "''${EMSCRIPTEN_SETTINGS}")' \
          'set(LIBUV_EMSCRIPTEN_FLAGS "''${EMSCRIPTEN_SETTINGS} -D_GNU_SOURCE")' \
        --replace-fail '-s EXIT_RUNTIME=1 -s MAIN_MODULE=1 -s LINKABLE=1 -s EXPORT_ALL=1' \
          '-s EXIT_RUNTIME=1 -s PROXY_TO_PTHREAD=1 -s MAIN_MODULE=1 -s LINKABLE=1'
      # GNU ar writes no symbol index for wasm objects; Lake takes the archiver from LEAN_AR.
      sed -i '/^export LEAN_PATH=/a export LEAN_AR=''${CMAKE_AR}' src/stdlib.make.in
      # The libraries `lean` links; the tools beside them (Lake, Leanc, …) are not built here.
      substituteInPlace src/stdlib.make.in \
        --replace-fail "\''${LEAN_EXTRA_LAKE_OPTS} \$(LAKE_EXTRA_ARGS)" "\''${LEAN_EXTRA_LAKE_OPTS} \$(LAKE_EXTRA_ARGS) Init Std Lean"
    '';
    # lean-i686 compiles the library here too: the same room for its threads.
    env = {
      LEAN_NUM_THREADS = "4";
      LEAN_STACK_SIZE_KB = "4096";
      # stdlib.make's shell, else `/usr/bin/env bash`, which the build sandbox lacks.
      LEAN_BASH = "${pkgs.bash}/bin/bash";
    };
    dontUseCmakeConfigure = true;
    configurePhase = ''
      runHook preConfigure
      # Emscripten builds its system libraries (threads, exceptions, LTO) into a cache on use.
      export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
      export NODE_OPTIONS=--max-old-space-size=8192
      emcmake cmake -S . -B build \
        -DCMAKE_BUILD_TYPE=Release \
        -DSTAGE1_PREV_STAGE=${lean-i686} \
        -DUSE_GMP=OFF -DUSE_MIMALLOC=OFF -DUSE_GITHASH=OFF \
        -DLEAN_CXX_STDLIB=-sDEFAULT_TO_CXX \
        -DINSTALL_LICENSE=OFF
      runHook postConfigure
    '';
    buildPhase = ''
      runHook preBuild
      cmake --build build --target stage1 -j$NIX_BUILD_CORES
      runHook postBuild
    '';
    installPhase = ''
      runHook preInstall
      mkdir -p $out/bin $out/lib
      cp build/stage1/bin/lean.js build/stage1/bin/lean.wasm $out/bin/
      cp -r build/stage1/lib/lean $out/lib/
      # The build's own files: archives, shared objects, Lake's traces and hashes.
      find $out/lib/lean -type f \( -name '*.a' -o -name '*.a.*' -o -name '*.so' \
        -o -name '*.trace' -o -name '*.hash' -o -name '*.rsp' \) -delete
      runHook postInstall
    '';
    dontStrip = true;
    dontFixup = true;
    meta.license = pkgs.lib.licenses.asl20;
  };
in
{
  inherit lean-i686 lean-wasm;
}
