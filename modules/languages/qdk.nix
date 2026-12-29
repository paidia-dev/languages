# The OpenQASM and the Q# package (languages/qdk, docs/plan.md L105): quantum programs, compiled and
# simulated by Microsoft's Quantum Development Kit. It has a compiler for each language and one of
# everything else, so the packages share all but the examples and the grammar:
#
#   engines.openqasm, engines.qsharp pkgs { }
#       The package directory built by `lib.mkLanguage'.
#   packages.openqasm, packages.qsharp
#       Those.
#   packages.qdk-workers
#       lsp.js and run.js, the two workers of both packages, bundled.
#   packages.qdk-notices
#       The crates that the module links, with their licences and texts.
#   checks.<id>-conformance
#       The conformance kit: a diagnostic, hover, completion, a definition, every example.
#   checks.<id>-tests
#       The verdicts on a page's tests (languages/qdk/tests.check.ts, L67).
#   checks.<id>-behaviour
#       What the kit does not ask (languages/qdk/behaviour.check.ts): the shots, the noise and the seed,
#       the circuit, the steps, the ways a program fails, rename and formatting.
#
# The module and its glue are the npm package `qsharp-lang' as Microsoft publishes it (_npm-tarballs.nix).
# That package holds no licence of the crates in the module. So their list is made from the lock file in the sources of the same version, from
# which the two grammars come too. The compiler is that of Microsoft's release script, for the
# standard library's licences alone: nothing is compiled here.
#
# Two workers (the framework's docs/protocol.md §3) on one module: `lsp' checks the text and never runs it,
# `run' runs it, in an instance of its own for each output.
#
# Licences: the kit, its library and its grammars are MIT, its crates MIT, Apache-2.0 and alike
# (qdk.THIRD-PARTY-NOTICES.txt).
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/qdk;
  tests = import ./_tests.nix;

  version = "1.35.0";
  libraries =
    pkgs:
    (import ./_npm-tarballs.nix { inherit lib pkgs; } "qdk" {
      qsharp-lang = {
        inherit version;
        hash = "sha512-g8oExoBlNOZcY0ow/mhyiV1PDskbZmN1hXn5GoTAyrFVgZw0mnTjEN2WaNEZAoO9XA00e3kMgD1N5kyaV4fz2Q==";
      };
    }).directory;
  sources =
    pkgs:
    pkgs.fetchFromGitHub {
      owner = "microsoft";
      repo = "qdk";
      tag = "v${version}";
      hash = "sha256-wngK34iqc62OBbMka7LB9liJm/39JDWFglY2NmwnBkM=";
    };

  timeoutMs = 30000;
  diagnostics = "application/vnd.playground.diagnostics+json";
  # The random numbers begin at the same place in each run, unless this is 0.
  seed = {
    id = "seed";
    title = "Random numbers (0: new each time)";
    type = "integer";
    default = 1;
    minimum = 0;
    maximum = 1000000;
  };
  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      kinds = [
        "text/x-ansi"
        "text/plain"
        "image/svg+xml"
        "application/vnd.playground.state+json"
        "application/vnd.playground.table+json"
        diagnostics
      ];
      params = [
        {
          id = "shots";
          title = "Shots";
          type = "integer";
          default = 100;
          minimum = 1;
          maximum = 10000;
        }
        # How likely a gate goes wrong.
        {
          id = "noise";
          title = "Noise (%)";
          type = "number";
          default = 0;
          minimum = 0;
          maximum = 100;
        }
        seed
      ];
      inherit timeoutMs;
    }
    {
      id = "circuit";
      title = "Circuit";
      triggers = [ "run" ];
      kinds = [
        "image/svg+xml"
        "application/vnd.playground.table+json"
        "text/plain"
        "text/x-ansi"
        diagnostics
      ];
      options = [
        {
          id = "boxes";
          title = "Operations";
          values = [
            {
              id = "open";
              title = "with their gates";
            }
            {
              id = "closed";
              title = "as boxes";
            }
          ];
        }
      ];
      inherit timeoutMs;
    }
    {
      id = "steps";
      title = "Steps";
      triggers = [ "run" ];
      kinds = [
        "application/vnd.playground.trace+json"
        "application/vnd.playground.state+json"
        "text/plain"
        "text/x-ansi"
        diagnostics
      ];
      params = [ seed ];
      inherit timeoutMs;
    }
    (tests.output timeoutMs)
  ];

  languages = {
    openqasm = {
      name = "OpenQASM";
      description = "OpenQASM 3 and 2, compiled and simulated by Microsoft's Quantum Development Kit: how often each result comes, with noise if you like, the circuit, and the quantum state after each statement. A simulator, for up to some twenty qubits that are entangled; no quantum computer runs the program.";
      aliases = [ "qasm" ];
      extension = "qasm";
      examples = [
        {
          name = "A Bell pair";
          file = "bell";
          expects = [
            "run"
            "circuit"
            "steps"
          ];
        }
        {
          name = "Teleportation";
          file = "teleport";
        }
        {
          name = "Grover's search";
          file = "grover";
        }
        {
          name = "A missing include";
          file = "include";
          status = "error";
        }
      ];
      probes = {
        diagnostic.text = "OPENQASM 3;\nqubit q;\nmeasur q;\n";
        hover = {
          text = "include \"stdgates.inc\";\nqubit[2] q;\ncx q[0], q[1];\n";
          line = 2;
          character = 1;
          contains = "operation cx(ctrl : Qubit";
        };
        completion = {
          text = "OPENQASM 3;\nqub";
          line = 1;
          character = 3;
          label = "qubit";
        };
        definition = {
          text = "gate twice a { }\nqubit q;\ntwice q;\n";
          line = 2;
          character = 2;
          target = {
            line = 0;
            character = 5;
          };
        };
      };
    };

    qsharp = {
      name = "Q#";
      description = "Q#, Microsoft's language for quantum programs, compiled and simulated by the Quantum Development Kit: what the program prints, how often each result comes, with noise if you like, the circuit, and the quantum state after each statement. A simulator, for up to some twenty qubits that are entangled; no quantum computer runs the program.";
      aliases = [ "qs" ];
      extension = "qs";
      examples = [
        {
          name = "A Bell pair";
          file = "bell";
          expects = [
            "run"
            "circuit"
            "steps"
          ];
        }
        {
          name = "A die";
          file = "random";
        }
        {
          name = "Teleportation";
          file = "teleport";
        }
        {
          name = "Grover's search";
          file = "grover";
        }
        {
          name = "A qubit that is not measured";
          file = "measure";
          status = "error";
        }
      ];
      probes = {
        diagnostic.text = "operation Main() : Unit {\n    Hello();\n}\n";
        hover = {
          text = "operation Main() : Unit {\n    use q = Qubit();\n    Reset(q);\n}\n";
          line = 2;
          character = 6;
          contains = "operation Reset(qubit : Qubit) : Unit";
        };
        completion = {
          text = "operation Main() : Unit {\n    Dump\n}\n";
          line = 1;
          character = 8;
          label = "DumpMachine";
        };
        definition = {
          text = "operation Two() : Int { 2 }\noperation Main() : Int { Two() }\n";
          line = 1;
          character = 26;
          target = {
            line = 0;
            character = 10;
          };
        };
      };
    };
  };

  # What the manifest says, without hashes and sizes.
  sourceFor =
    id:
    let
      language = languages.${id};
      worker = name: serves: {
        id = name;
        inherit serves;
        variants = [
          {
            runtime = "wasm";
            entry = "${name}.js";
            files = [
              "${name}.js"
              "qsc_wasm_bg.wasm"
            ];
            policy = "wasm";
          }
        ];
      };
    in
    {
      inherit (language) name description aliases;
      version = "Quantum Development Kit ${version}";
      inherit outputs;
      extensions = [ ".${language.extension}" ];
      grammar = {
        scopeName = "source.${id}";
        path = "${id}.tmLanguage.json";
      };
      editor.comments.line = "//";
      workers = [
        (worker "lsp" [ "lsp" ])
        (worker "run" [ "outputs" ])
      ];
      examples =
        map (
          { name, file, ... }@example:
          {
            inherit name;
            path = "examples/${file}.${language.extension}";
            expected = lib.genAttrs (example.expects or [ "run" ]) (output: "examples/${file}.${output}");
          }
          // lib.optionalAttrs (example ? status) { inherit (example) status; }
        ) language.examples
        ++ [ (tests.example language.extension) ];
      license = "(MIT OR Apache-2.0) AND MIT AND Apache-2.0 AND 0BSD AND ISC AND Zlib AND CC0-1.0 AND Unicode-3.0 AND SunPro AND Apache-2.0 WITH LLVM-exception";
    };

  mkEngine =
    id: pkgs: _args:
    let
      packages = self.packages.${pkgs.stdenv.hostPlatform.system};
    in
    cp.mkLanguage pkgs {
      inherit id;
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${packages.qdk-workers}/{lsp,run}.js ${libraries pkgs}/qsharp-lang/lib/web/qsc_wasm_bg.wasm $out/
        cp --no-preserve=mode ${sources pkgs}/source/vscode/syntaxes/${id}.tmLanguage.json $out/
        ${lib.optionalString (id == "qsharp") ''
          # Type arguments, three deep: a pattern that calls itself cannot be compiled for a page (L73).
          substituteInPlace $out/qsharp.tmLanguage.json --replace-fail \
            '(?<type_args>\\s*<([^<>]|\\g<type_args>)+>\\s*)?' \
            '(\\s*<(?:[^<>]|<(?:[^<>]|<[^<>]*>)*>)*>)?'
        ''}
        cp ${sources pkgs}/LICENSE.txt $out/qdk.LICENSE.txt
        cp ${packages.qdk-notices}/* $out/
        cp ${root}/examples/${id}/* $out/examples/
      '';
      source = sourceFor id;
    };

  ids = builtins.attrNames languages;
in
{
  # What flakeModules.default calls for `paidia.languages.openqasm' and `.qsharp'.
  flake.engines = lib.genAttrs ids (id: cp.mkEngine id (mkEngine id));

  perSystem =
    { config, pkgs, ... }:
    let
      packages = lib.genAttrs ids (id: mkEngine id pkgs { });
      rust = (inputs.rust-overlay.lib.mkRustBin { } pkgs).stable."1.99.1".minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
      };
      craneLib = (inputs.crane.mkLib pkgs).overrideToolchain rust;
    in
    {
      toolchains.qdk = {
        source = "npm:qsharp-lang";
        languages = ids;
        inherit version;
        tag = "*";
      };

      packages = packages // {
        qdk-notices = import ./_crates/notices.nix { inherit pkgs; } {
          name = "qdk";
          toolchain = rust;
          # Never built: the list is made from its lock file.
          program = craneLib.mkCargoDerivation {
            pname = "qdk";
            inherit version;
            src = sources pkgs;
            cargoVendorDir = craneLib.vendorCargoDeps { src = sources pkgs; };
            cargoArtifacts = null;
            strictDeps = true;
            buildPhaseCargoCommand = "false";
          };
          manifest = "source/wasm/Cargo.toml";
          package = "qsc_wasm";
        };

        qdk-workers = config.npmTask {
          name = "qdk-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/ended.ts
            ../../languages/library-text.ts
            ../../languages/areas.ts
            ../../languages/chart.ts
            ../../languages/described.ts
            ../../languages/show.ts
            tests.shared
          ];
          script = ''
            cp -r ${libraries pkgs} languages/qdk/node_modules
            node languages/qdk/build.ts $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = lib.concatMapAttrs (id: package: {
        "${id}-conformance" = cp.checkLanguage pkgs package (
          languages.${id}.probes // { invalid = languages.${id}.probes.diagnostic; }
        );
        "${id}-tests" = tests.check config {
          inherit id package;
          directory = "qdk";
          arguments = id;
        };
        "${id}-behaviour" = config.npmTask {
          name = "${id}-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/qdk/behaviour.check.ts ${id} ${package}";
        };
      }) packages;
    };
}
