# AtomVM for the browser, from its source: its own platform for Emscripten, with
# atomvm.patch, and the library it runs, OTP's own.
#
#   wasm     AtomVM.js, AtomVM.wasm: one thread, no shared memory
#   library  erlang.avm: OTP's compiler, stdlib and what kernel modules they need,
#            AtomVM's modules bound to its virtual machine, the two joined where both
#            have one (languages/erlang/beam/atomvm/merge.erl), and the playground's
#            own; the archive is AtomVM's format, made by its packbeam
#
# The patch (197 added lines; AtomVM's build for the web needs threads, so shared memory, which
# only an isolated frame has):
#   - AVM_EMSCRIPTEN_JSPI, a build option: no `-pthread'; where the virtual machine
#     has nothing to do it suspends (JavaScript Promise Integration) until a message
#     or a timer, instead of waiting on a condition variable, and while it computes it
#     does so for a moment every 50 ms, or JavaScript would never have a turn; one that
#     the page has done with leaves its stack, as V8 frees no suspended stack, nor the
#     memory it holds; what the other build hands to the browser's main thread is a call;
#     a module that is not there is not asked of the network; a classic script, which the
#     sandbox's workers load
#   - OTP 29's instruction `is_any_native_record', whose answer is no: OTP's
#     evaluator and formatter use it, and AtomVM has no such records
#   - a native function that waits for another process, called last in a function that
#     has a stack frame (`process_info/2' of another process), returns to the right place
#   - `undef' says which function is missing, and `{badkey, Key}' which key
#   - a process made to run a function that is missing (`spawn/3') fails alone, where it ended
#     the virtual machine; one can run a function built into `erlang', or `fun M:F/0'; for a fun
#     that takes arguments none is made (`badarity'), where they were `[]'
#   - `term_to_binary', which the compiler uses for a program's literals, keeps a list of more
#     than 65535 bytes whole
#   - a small message is copied into the heap of the process that receives it, if there is room:
#     beside the heap, as they all were, it had the whole heap copied, so that a program with
#     much in memory took quadratic time to print, which is a message for each call
#   - a literal of a module, which is read beside the heap too, had the whole heap copied at
#     the next call of a native function: they are copied in once they are 32, or a quarter
#     of the heap
#
# Build options: AVM_DISABLE_SMP, one scheduler; AVM_PRINT_PROCESS_CRASH_DUMPS, the
# error report of a process that ends with an exception; the interpreter alone, as
# its compiler to WebAssembly at run time (`AVM_DISABLE_JIT', off for this platform by
# default) needs a second copy of each module.
{
  pkgs,
  src,
  # The Erlang of the machine that builds, for its tools and the modules of its runtime.
  erlang,
  # kernel, stdlib and the compiler, as `<name>/ebin', of the release the package is.
  applications,
  # EUnit of the same release (`ebin' and `include'), and OTP's source, for the headers.
  eunit,
  otp,
  # languages/erlang/beam
  beam,
}:
let
  version = "0.7-${builtins.substring 0 7 src.rev}";

  # The zlib that Emscripten builds for `-sUSE_ZLIB', which it would download: its own
  # port's archive, by the hash its recipe names (tools/ports/zlib.py).
  zlibUrl = "https://github.com/madler/zlib/archive/refs/tags/v1.3.2.tar.gz";
  zlib = pkgs.fetchurl {
    url = zlibUrl;
    sha512 = "16fea4df307a68cf0035858abe2fd550250618a97590e202037acd18a666f57afc10f8836cbbd472d54a0e76539d0e558cb26f059d53de52ff90634bbf4f47d4";
  };
in
rec {
  wasm = pkgs.stdenv.mkDerivation {
    pname = "atomvm-wasm";
    inherit version src;
    patches = [ ./atomvm.patch ];
    # A change of the source around it is an error, not a guess.
    patchFlags = [
      "-p1"
      "-F0"
    ];
    nativeBuildInputs = [
      pkgs.emscripten
      pkgs.cmake
      pkgs.ninja
      pkgs.gperf
      pkgs.python3
    ];
    configurePhase = ''
      runHook preConfigure
      export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
      mkdir -p $EM_CACHE/ports/zlib
      tar xzf ${zlib} -C $EM_CACHE/ports/zlib
      echo ${zlibUrl} > $EM_CACHE/ports/zlib/.emscripten_url
      cp -rL --no-preserve=mode ${pkgs.mbedtls.src} $TMPDIR/mbedtls
      emcmake cmake -S src/platforms/emscripten -B build -G Ninja \
        -DCMAKE_BUILD_TYPE=Release \
        -DAVM_EMSCRIPTEN_JSPI=ON -DAVM_DISABLE_SMP=ON -DAVM_PRINT_PROCESS_CRASH_DUMPS=ON \
        -DFETCHCONTENT_SOURCE_DIR_MBEDTLS=$TMPDIR/mbedtls
      runHook postConfigure
    '';
    buildPhase = ''
      runHook preBuild
      ninja -C build -j''${NIX_BUILD_CORES:-1} AtomVM
      runHook postBuild
    '';
    installPhase = ''
      mkdir $out
      cp build/src/AtomVM.wasm $out/
      cp build/src/AtomVM.mjs $out/AtomVM.js
      cp LICENSES/Apache-2.0.txt $out/LICENSE
    '';
    dontFixup = true;
  };

  # AtomVM's tool that makes an archive, a published package of its project (the one its
  # own build fetches).
  packbeam = pkgs.beamPackages.fetchHex {
    pkg = "atomvm_packbeam";
    version = "0.8.2";
    sha256 = "e60a55e2184698ec485fb1d02166b4cd173bbce5c99c7bced49a6e9be5f948ad";
  };

  library = pkgs.runCommand "erlang-avm" { nativeBuildInputs = [ erlang ]; } ''
    mkdir tools own atomvm out $out
    # Compiled from here, so that no path of this machine is in a stack trace.
    cp -r --no-preserve=mode ${src}/libs libs
    cp -r --no-preserve=mode ${beam} beam
    erlc -o tools ${packbeam}/src/*.erl beam/atomvm/merge.erl
    erlc +debug_info -o own beam/atomvm/avm_*.erl

    # AtomVM's modules that the joined ones take from, and those it is called by.
    estdlib="erlang erts_debug erts_internal os code init file crypto maps binary unicode ets proc_lib timer"
    for m in $estdlib; do
      erlc +debug_info -I libs/include -o atomvm libs/estdlib/src/$m.erl
    done
    erlc -I libs/include -o out libs/eavmlib/src/{atomvm,console,port,timer_manager}.erl \
      libs/avm_emscripten/src/emscripten.erl

    # OTP's, and over them the joined ones and the playground's. Without `dets', whose tables
    # are files, a program that uses it is told so.
    cp --no-preserve=mode ${applications}/{stdlib,compiler}/ebin/*.beam \
      ${applications}/kernel/ebin/{error_logger,logger_formatter,erl_erts_errors}.beam out/
    rm out/dets*.beam
    # EUnit, which runs a page's tests, without its listeners for files and the like; and the headers of
    # its macros, by the paths that `-include_lib' has, without their comments: there are no files.
    cp --no-preserve=mode ${eunit}/ebin/eunit{,_autoexport,_data,_lib,_listener,_serial,_server,_test,_tty}.beam out/
    # AtomVM's processes have no priority; the lowest is one that EUnit's group leader takes as it ends.
    cp --no-preserve=mode ${otp}/lib/eunit/src/eunit_{proc.erl,internal.hrl} .
    substituteInPlace eunit_proc.erl --replace-fail 'process_flag(priority, ' '('
    erlc +deterministic -DNOTEST -I ${eunit}/include -o out eunit_proc.erl
    erl -noshell -eval '
      Text = fun(File) ->
          {ok, Bytes} = file:read_file(File),
          Lines = string:split(unicode:characters_to_list(Bytes), "\n", all),
          lists:flatten([[case L of "%" ++ _ -> ""; _ -> L end, $\n] || L <- Lines])
      end,
      Clauses = [io_lib:format("text(~p) -> ~p;~n", [Name, Text(File)]) || {Name, File} <- [
          {"eunit/include/eunit.hrl", "${eunit}/include/eunit.hrl"},
          {"stdlib/include/assert.hrl", "${otp}/lib/stdlib/include/assert.hrl"}]],
      ok = file:write_file("playground_headers.erl", unicode:characters_to_binary(
          ["-module(playground_headers).\n-export([text/1]).\n", Clauses, "text(_) -> none.\n"])),
      halt().'
    erlc +deterministic -o out playground_headers.erl
    erl -noshell -pa tools -s merge main -extra out \
      ${applications}/{stdlib,kernel}/ebin ${erlang}/lib/erlang/lib/erts-*/ebin -- atomvm -- own
    rm beam/atomvm/{avm_*,merge}.erl
    erlc +deterministic -o out beam/playground*.erl beam/atomvm/*.erl

    # The start module comes first; the lines of stack traces are kept.
    cd out
    erl -noshell -pa ../tools -eval '
      Beams = ["playground_host.beam" | filelib:wildcard("*.beam") -- ["playground_host.beam"]],
      ok = packbeam_api:create(os:getenv("out") ++ "/erlang.avm", Beams, #{start_module => playground_host, include_lines => true}),
      halt().'
  '';
}
