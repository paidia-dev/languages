# The toolchain of the Zig package (../zig.nix; docs/plan.md L43), which runs in the browser: Zig and
# its language server ZLS, each from its own source and built for WASI by nixpkgs' Zig of the same
# release. Zig's own build has a kind for this, `-Ddev=wasm', which zigtools' playground is made with
# too: one thread, its own generator of WebAssembly and its own linker, no LLVM.
#
#   zig       zig.wasm. lines.patch and traces.patch make programs keep the places of their statements,
#             so that a panic and an error say where; each says in its header what it does
#   library   library.tar: Zig's library and its test runner, in Zig's text, as Zig compiles them into
#             each program, and compiler_rt.o, the functions that the generator calls, compiled once
#   zls       zls.wasm: ZLS behind the functions of zls.zig, which the page gives one message at a time
#             (zigtools' playground has it). zls.patch lets it find a site's libraries, for which it
#             would run a build script
#   licenses  Zig's, ZLS's and those of the packages ZLS is made with, all MIT; and of what Zig's
#             library is ported from: musl (MIT), Go (BSD-3-Clause), LLVM's compiler-rt (Apache-2.0 with
#             LLVM's exception)
{ pkgs, lib }:
let
  inherit (pkgs) zig zls;
  release = lib.versions.majorMinor;

  # Zig reads and writes these; the store has neither.
  caches = "export ZIG_GLOBAL_CACHE_DIR=$TMPDIR/cache ZIG_LOCAL_CACHE_DIR=$TMPDIR/cache";

  src = pkgs.applyPatches {
    name = "zig-${zig.version}-playground";
    inherit (zig) src;
    patches = [
      ./lines.patch
      ./traces.patch
    ];
    patchFlags = [
      "-p1"
      "-F0"
    ];
  };

  compiler = pkgs.runCommand "zig-wasm-${zig.version}" { nativeBuildInputs = [ zig ]; } ''
    ${caches}
    cp -r --no-preserve=mode ${src} source
    cd source
    zig build -j$NIX_BUILD_CORES --prefix $TMPDIR/built --release=fast \
      -Dtarget=wasm32-wasi -Ddev=wasm -Dsingle-threaded=true -Dstrip=true -Dno-lib \
      -Ddebug-extensions=true -Dversion-string=${zig.version}
    install -Dm644 $TMPDIR/built/bin/zig.wasm $out/zig.wasm
  '';

  library = pkgs.runCommand "zig-library-${zig.version}" { nativeBuildInputs = [ zig ]; } ''
    ${caches}
    mkdir $out files
    cp -r --no-preserve=mode ${src}/lib lib
    zig build-obj lib/compiler_rt.zig --zig-lib-dir lib -target wasm32-wasi -Osmall -fstrip \
      -femit-bin=files/compiler_rt.o
    (cd lib && find std compiler/test_runner.zig -name '*.zig' -exec cp --parents -t ../files {} +)
    tar cf $out/library.tar -C files --format=ustar --sort=name --mtime=@1 --owner=0 --group=0 \
      --numeric-owner --mode=u+w std compiler compiler_rt.o
  '';

  server = pkgs.runCommand "zls-wasm-${zls.version}" { nativeBuildInputs = [ zig ]; } ''
    ${caches}
    mkdir -p $TMPDIR/cache
    ln -s ${zls.zigDeps} $TMPDIR/cache/p
    cp ${./zls}/build.zig ${./zls}/build.zig.zon ${./zls}/zls.zig .
    cp -r --no-preserve=mode ${zls.src} zls
    patch -d zls -p1 -F0 < ${./zls.patch}
    zig build -j$NIX_BUILD_CORES --prefix $TMPDIR/built --release=fast
    install -Dm644 $TMPDIR/built/bin/zls.wasm $out/zls.wasm
  '';
in
assert lib.assertMsg (
  release zig.version == release zls.version
) "ZLS ${zls.version} is not for Zig ${zig.version}";
{
  inherit
    compiler
    library
    server
    src
    ;
  inherit (zig) version;
  licenses = pkgs.runCommand "zig-licenses" { } ''
    mkdir $out
    cp ${zig.src}/LICENSE $out/zig.LICENSE
    cp ${(import ../_musl.nix { inherit pkgs; }).wasi-libc} $out/musl.LICENSE
    cp ${zig.src}/lib/libcxx/LICENSE.TXT $out/llvm.LICENSE
    cp ${./go.LICENSE} $out/go.LICENSE
    cp ${zls.src}/LICENSE $out/zls.LICENSE
    for name in diffz known_folders lsp_kit; do
      tar xzOf ${zls.zigDeps}/$name-*.tar.gz --wildcards "$name-*/LICENSE" > $out/$name.LICENSE
    done
  '';
}
