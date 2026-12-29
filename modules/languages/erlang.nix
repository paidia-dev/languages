# The Erlang language package (languages/erlang, docs/plan.md L45), on two virtual machines:
# OTP's own, the BEAM, where the page's frame has threads, and AtomVM elsewhere. On both,
# OTP's own compiler and library.
#
#   packages.erlang            the package directory: manifest.json, the workers, both
#                              virtual machines and their archives, the documentation, the
#                              grammar and the examples, with their licences
#   packages.erlang-beam       the BEAM and its OTP, by Popcorn (_erlang/beam.nix)
#   packages.erlang-otp        otp.tar: kernel, stdlib, the compiler, eunit, their include
#                              files and the package's own modules, as files for the BEAM
#   packages.erlang-atomvm     AtomVM.js and AtomVM.wasm (_erlang/atomvm.nix)
#   packages.erlang-library    erlang.avm: the same for AtomVM, of the include files only those
#                              of eunit
#   packages.erlang-docs       docs.json: what hover and completion know of OTP's library
#   packages.erlang-workers, packages.erlang-grammar
#                              the workers, bundled; Shiki's Erlang grammar
#   checks.erlang-conformance  the conformance kit on each virtual machine: a diagnostic,
#                              hover and completion, every example, cancellation; the
#                              second must answer as the first
#   checks.erlang-input        on each: a line of stdin and arguments reach the program, a run
#                              leaves nothing to the next, OTP's behaviours work, what it lacks is
#                              an error, lines count from the reader's own first, two runs at once
#                              do not mix (languages/erlang/input.check.ts)
#   checks.erlang-tests        a page's tests on each: their verdicts, an exception, a loop
#                              (languages/erlang/tests.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), each on either virtual machine:
#   lsp   OTP's preprocessor, parser and compiler, for the errors and warnings as the text
#         changes; hover and completion from OTP's documentation.
#   run   `run' compiles the program, loads it and calls its `main'; `check' runs a page's
#         tests by EUnit; `core' and `beam' are the compiler's listings, each line linked to
#         the program's.
#
# Licences: OTP, Popcorn, AtomVM, mbedTLS in it and the grammar are Apache-2.0. In the BEAM
# also PCRE2 (its own SPDX line), Ryu (Apache-2.0 WITH LLVM-exception, with a part BSL-1.0),
# Zstandard (BSD-3-Clause) and zlib; in AtomVM a decoder of UTF-8 (MIT); in both the C library
# (musl) and Emscripten's runtime (MIT); in OTP's library Unicode's data.
{
  lib,
  self,
  cp,
  inputs,
  ...
}:
let
  root = ../../languages/erlang;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [
        "stdin"
        "argv"
      ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 60000;
    }
    (tests.output 60000)
    {
      id = "core";
      title = "Core Erlang";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.code+json"
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 60000;
    }
    {
      id = "beam";
      title = "BEAM assembly";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.code+json"
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 60000;
    }
  ];

  tests = import ./_tests.nix;

  examples = [
    {
      name = "A telephone exchange that survives a crash";
      file = "processes";
    }
    {
      name = "The whispering game";
      file = "whispers";
    }
    {
      name = "Whose blood can help whom";
      file = "blood";
    }
    {
      name = "A drinks machine, as a gen_server";
      file = "gen-server";
    }
    {
      name = "Spelled for the phone, from the input";
      file = "input";
      stdin = "examples/input.stdin";
    }
    {
      name = "A forgotten weight: no clause matches";
      file = "no-clause";
      status = "error";
    }
    {
      name = "Two slips of the finger, a compile error";
      file = "compile-error";
      status = "error";
    }
  ];

  # OTP 29 for the machine that builds. What the package runs is the release Popcorn builds.
  erlangFor = pkgs: pkgs.beamMinimal29Packages.erlang;

  # Under a name without its version.
  eunitFor =
    pkgs:
    pkgs.runCommand "eunit" { } "mkdir $out; cp -r ${erlangFor pkgs}/lib/erlang/lib/eunit-* $out/eunit";

  atomvmFor =
    pkgs:
    import ./_erlang/atomvm.nix {
      inherit pkgs;
      src = inputs.atomvm;
      erlang = erlangFor pkgs;
      eunit = "${eunitFor pkgs}/eunit";
      otp = inputs.popcorn-otp;
      applications = "${self.packages.${pkgs.stdenv.hostPlatform.system}.erlang-beam}/lib";
      beam = root + "/beam";
    };

  beamFiles = [
    "beam.emu.mjs"
    "beam.wasm"
    "otp.tar"
    "config.json"
  ];
  atomvmFiles = [
    "AtomVM.js"
    "AtomVM.wasm"
    "erlang.avm"
    "config.json"
  ];

  # A worker on each virtual machine, the BEAM first.
  variants = worker: files: [
    {
      runtime = "wasm";
      entry = "${worker}-beam.js";
      files = [ "${worker}-beam.js" ] ++ files ++ beamFiles;
      requires = [ "threads" ];
      policy = "wasm";
    }
    {
      runtime = "wasm";
      entry = "${worker}-atomvm.js";
      files = [ "${worker}-atomvm.js" ] ++ files ++ atomvmFiles;
      probes = [ "jspi" ];
      lacks = [
        "integers of more than 256 bits"
        "regular expressions (re)"
        "ets: ordered tables, traversal, match and select"
        "files, and so -include and -include_lib, except of eunit.hrl"
        "new code for a module that is loaded"
        "lists:keyfind and keymember: 1 does not find 1.0"
        "the fun and its arguments in a badarity error"
        "speed: a program of 100 lines takes several seconds to start"
      ];
      policy = "wasm";
    }
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        erlang-beam
        erlang-otp
        erlang-atomvm
        erlang-library
        erlang-docs
        erlang-grammar
        erlang-workers
        erlang-licenses
        ;
      inherit (erlang-beam) version;
      source = {
        name = "Erlang";
        description = "Erlang/OTP 29 in your browser: compiled by OTP's own compiler, with its errors and warnings as you type, and run on its own virtual machine, the BEAM (Popcorn's build): processes, messages and the whole standard library. Where the browser gives the page no threads (Firefox and Safari today), it runs on AtomVM, a smaller one: a call of what that lacks is an error that says so.";
        aliases = [ "erl" ];
        extensions = [
          ".erl"
          ".escript"
        ];
        inherit version outputs;
        grammar = {
          scopeName = "source.erlang";
          path = "erlang.tmLanguage.json";
        };
        editor = {
          comments.line = "%";
          brackets = [
            [
              "{"
              "}"
            ]
            [
              "["
              "]"
            ]
            [
              "("
              ")"
            ]
            [
              "<<"
              ">>"
            ]
          ];
          quotes = [
            "\""
            "'"
          ];
          indentAfter = [
            "->"
            "of"
            "if"
            "begin"
            "receive"
            "after"
            "try"
            "catch"
            "maybe"
            "else"
          ];
          indentUnit = "    ";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = variants "lsp" [ "docs.json" ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            # A program that has no input text asks the reader for each line.
            variants = map (v: v // { features = [ "input" ]; }) (variants "run" [ ]);
          }
        ];
        examples =
          map (
            e:
            {
              inherit (e) name;
              path = "examples/${e.file}.erl";
              expected = "examples/${e.file}.expected";
            }
            // lib.intersectAttrs {
              status = null;
              stdin = null;
            } e
          ) examples
          ++ [ (tests.example "erl") ];
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND MIT AND Zlib AND BSD-3-Clause AND (BSD-3-Clause WITH PCRE2-exception) AND (Apache-2.0 WITH LLVM-exception) AND BSL-1.0 AND Unicode-3.0 AND SunPro";
      };
      src = pkgs.runCommand "playground-erlang-files" { } ''
        mkdir -p $out
        cp ${erlang-workers}/*.js ${erlang-docs}/docs.json $out/
        cp ${erlang-beam}/beam.{emu.mjs,wasm} ${erlang-otp}/otp.tar $out/
        cp ${erlang-atomvm}/AtomVM.{js,wasm} ${erlang-library}/erlang.avm $out/
        cp ${erlang-grammar}/erlang.tmLanguage.json ${erlang-licenses}/* $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "erlang" ])} $out/erlang.tmLanguage.LICENSE
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit version; })} $out/config.json
        cp -r ${root}/examples $out/examples
      '';
    in
    cp.mkLanguage pkgs {
      id = "erlang";
      inherit src source;
    };
in
{
  flake.engines.erlang = cp.mkEngine "erlang" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      erlang = mkPackage pkgs;
      otp = erlangFor pkgs;
    in
    {
      toolchains.otp = {
        source = "https://github.com/erlang/otp";
        languages = [
          "erlang"
          "elixir"
        ];
        tag = "OTP-*";
        version = config.packages.erlang-beam.version;
      };
      toolchains.popcorn = {
        source = "https://github.com/software-mansion/popcorn";
        languages = [
          "erlang"
          "elixir"
        ];
        version = (lib.importJSON ../../nix/inputs/flake.lock).nodes.popcorn.original.ref;
      };
      toolchains.atomvm = {
        source = "https://github.com/atomvm/AtomVM";
        languages = [
          "erlang"
          "elixir"
        ];
        version = inputs.atomvm.rev;
        branch = "release-0.7";
      };

      packages = {
        erlang-beam = import ./_erlang/beam.nix {
          inherit pkgs;
          inherit (inputs) popcorn;
          otp = inputs.popcorn-otp;
          erlang = otp;
        };

        erlang-otp = import ./_erlang/archive.nix {
          inherit pkgs;
          name = "erlang-otp";
          erlang = otp;
          beam = config.packages.erlang-beam;
          otp = inputs.popcorn-otp;
          applications = [
            "${eunitFor pkgs}/eunit"
          ];
          sources = root + "/beam";
        };

        erlang-atomvm = (atomvmFor pkgs).wasm;
        erlang-library = (atomvmFor pkgs).library;

        # The modules a program here can use, of stdlib, kernel, erts and the compiler.
        erlang-docs = pkgs.runCommand "erlang-docs" { nativeBuildInputs = [ otp ]; } ''
          mkdir $out
          erlc ${root}/beam/docs.erl
          lib=${otp}/lib/erlang/lib
          erl -noshell -s docs main -extra $out/docs.json \
            $lib/stdlib-*/ebin/{array,base64,binary,calendar,dict,digraph,digraph_utils,epp,erl_error,erl_eval,erl_parse,erl_pp,erl_scan,ets,filename,gb_sets,gb_trees,gen_event,gen_server,gen_statem,io,io_lib,json,lists,maps,math,orddict,ordsets,proc_lib,proplists,queue,rand,re,sets,sofs,string,supervisor,sys,timer,unicode,uri_string}.beam \
            $lib/kernel-*/ebin/{application,code,error_logger,file,logger,os,pg}.beam \
            $lib/erts-*/ebin/{atomics,counters,erlang,persistent_term}.beam \
            $lib/compiler-*/ebin/compile.beam
        '';

        # The licences that travel with the package.
        erlang-licenses = pkgs.runCommand "erlang-licenses" { nativeBuildInputs = [ pkgs.python3 ]; } ''
          mkdir $out
          erts=${inputs.popcorn-otp}/erts/emulator
          cp ${config.packages.erlang-beam}/LICENSE $out/otp.LICENSE.txt
          cp ${config.packages.erlang-beam}/popcorn.LICENSE $out/popcorn.LICENSE.txt
          cp $erts/pcre/LICENCE $out/pcre2.LICENSE.txt
          cp $erts/zstd/LICENSE $out/zstd.LICENSE.txt
          { python3 -I ${./_cc/notices.py} $erts ryu; cat $erts/ryu/LICENSE-Apache2; } > $out/ryu.LICENSE.txt
          cp $erts/ryu/LICENSE-Boost $out/ryu-boost.LICENSE.txt
          cp ${pkgs.spdx-license-list-data.text}/text/Unicode-3.0.txt $out/unicode.LICENSE.txt
          # And the MIT licence of a decoder in it (src/libAtomVM/unicode.c).
          { cat ${inputs.atomvm}/LICENSES/Apache-2.0.txt; echo
            sed 's/\[year\] \[fullname\]/2008-2010 Bjoern Hoehrmann <bjoern@hoehrmann.de>/' \
              ${inputs.atomvm}/LICENSES/MIT.txt
            printf '\nIt holds Mbed TLS %s, Copyright The Mbed TLS Contributors, under the Apache-2.0 above.\n' \
              ${pkgs.mbedtls.version}
          } > $out/atomvm.LICENSE.txt
          tar xOf ${pkgs.zlib.src} --wildcards '*/LICENSE' > $out/zlib.LICENSE.txt
          cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE.txt
          cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE.txt
          cp ${pkgs.emscripten}/share/emscripten/system/lib/compiler-rt/LICENSE.TXT $out/compiler-rt.LICENSE.txt
        '';

        erlang-workers = config.npmTask {
          name = "erlang-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            tests.shared
            ../../languages/ended.ts
            ../../languages/own-names.ts
          ];
          script = "node languages/erlang/build.ts $TMPDIR/workers languages/erlang/{lsp,run}-{beam,atomvm}.ts";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        erlang-grammar = config.npmTask {
          name = "erlang-grammar";
          files = [ (root + "/grammar.ts") ];
          script = "node languages/erlang/grammar.ts $TMPDIR/grammar erlang";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        inherit erlang;
      };

      checks = {
        erlang-conformance = cp.checkLanguage pkgs erlang {
          invalid.text = "main() -> X.\n";
          diagnostic.text = "main() -> X.\n";
          definition = {
            text = "main() ->\n    double(2).\n\ndouble(N) -> 2 * N.\n";
            line = 1;
            character = 6;
            target = {
              line = 3;
              character = 0;
            };
          };
          hover = {
            text = "main() -> lists:reverse([1, 2]).\n";
            line = 0;
            character = 18;
            contains = "reverse(List1)";
          };
          completion = {
            text = "main() -> lists:rev\n";
            line = 0;
            character = 19;
            label = "reverse";
          };
          waits.text = ''
            main() -> io:format("one~n"), timer:sleep(100), io:format("two~n").
          '';
        };

        erlang-tests = tests.check config {
          id = "erlang";
          package = erlang;
        };

        erlang-input = config.npmTask {
          name = "erlang-input";
          full = true;
          files = [
            (root + "/input.check.ts")
            (root + "/input-cases.check.ts")
            (root + "/behaviours.check.ts")
          ];
          script = "node languages/erlang/input.check.ts ${erlang}";
        };
      };
    };
}
