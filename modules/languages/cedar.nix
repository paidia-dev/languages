# The Cedar language package (languages/cedar, docs/plan.md L109): access policies, decided by Cedar's own
# authorizer, checked against a schema by its validator, and written with its own language server:
#
#   packages.cedar            the package directory: manifest.json, the worker, the module, the grammar and
#                             the examples, with their licences
#   packages.cedar-wasm       cedar_playground.wasm: languages/cedar/engine, built in Cedar's workspace
#   packages.cedar-notices    the licences of its crates
#   packages.cedar-grammar    the grammar of Cedar's extension for VS Code
#   packages.cedar-worker     worker.js, with wasm-bindgen's glue, and the module
#   checks.cedar-conformance  the conformance kit: errors, hover, completion, files, every example
#   checks.cedar-behaviour    the places and words of mistakes, the files, the fixes, the formatter
#                             (languages/cedar/behaviour.check.ts)
#
# Why not the npm package: `@cedar-policy/cedar-wasm' has no hover and no completion. Cedar's language server
# has both, in functions that any program may call, but no build for a browser. The crate here has the
# functions of the npm package and those. Its download is 5 % larger.
#
# The crate becomes a member of Cedar's workspace, so Cedar's own Cargo.lock pins what it links: `cargo
# update' offline only adds the member. The glue is written by the version of wasm-bindgen in that lock.
#
# Licences: Cedar and its grammar are Apache-2.0, its crates MIT, MIT-0, Apache-2.0, Unicode-3.0, Zlib
# and ISC (cedar.THIRD-PARTY-NOTICES.txt names each).
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/cedar;
  version = "4.16.0";
  grammarRev = "eb63daec70f2ee8b14b049707cc787678918901b";

  tests = import ./_tests.nix;

  diagnostics = "application/vnd.playground.diagnostics+json";
  output = id: title: kinds: {
    inherit id title kinds;
    triggers = [
      "run"
      "change"
    ];
  };

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system})
        cedar-grammar
        cedar-notices
        cedar-wasm
        cedar-worker
        ;
    in
    cp.mkLanguage pkgs {
      id = "cedar";
      src = pkgs.runCommand "playground-cedar-files" { } ''
        mkdir -p $out/examples
        cp ${cedar-worker}/* ${cedar-grammar}/* ${cedar-notices}/* $out/
        cp ${cedar-wasm.src}/LICENSE $out/cedar.LICENSE.txt
        cp ${cedar-wasm.src}/NOTICE $out/cedar.NOTICE.txt
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "Cedar";
        description = "Cedar ${version}, the policy language: who may do what. Each request is decided by Cedar's own authorizer and names the policy that decided, and the schema finds mistakes as you type. Bring a schema, entities and requests of your own, or use a small site for photos.";
        aliases = [ ];
        extensions = [ ".cedar" ];
        inherit version;
        readsFiles = true;
        grammar = {
          scopeName = "source.cedar";
          path = "cedar.tmLanguage.json";
        };
        editor = {
          comments.line = "//";
          indentUnit = "  ";
        };
        workers = [
          {
            id = "cedar";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "wasm";
                entry = "worker.js";
                files = [
                  "worker.js"
                  "cedar_playground_bg.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [
          (output "decisions" "Decisions" [
            "application/vnd.playground.table+json"
            "text/plain"
            diagnostics
          ])
          (output "policies" "Policies" [
            "application/vnd.playground.table+json"
            "text/plain"
            diagnostics
          ])
          (output "entities" "Entities" [
            "application/vnd.playground.graph+json"
            "application/vnd.playground.code+json"
            diagnostics
          ])
          (tests.output 20000)
        ];
        examples = [
          {
            name = "Photos for friends, and a private diary";
            path = "examples/photos.cedar";
            expected = {
              decisions = "examples/photos.decisions";
              policies = "examples/photos.policies";
              entities = "examples/photos.entities";
            };
          }
          {
            name = "Who reads a school report";
            path = "examples/school.cedar";
            files = [
              {
                path = "schema.cedarschema";
                source = "examples/school.cedarschema";
              }
              {
                path = "entities.json";
                source = "examples/school.entities.json";
              }
              {
                path = "requests.json";
                source = "examples/school.requests.json";
              }
            ];
            expected.decisions = "examples/school.decisions";
          }
          {
            name = "Records of a clinic";
            path = "examples/clinic.cedar";
            files = [
              {
                path = "schema.cedarschema";
                source = "examples/clinic.cedarschema";
              }
              {
                path = "entities.json";
                source = "examples/clinic.entities.json";
              }
              {
                path = "requests.json";
                source = "examples/clinic.requests.json";
              }
            ];
            expected.decisions = "examples/clinic.decisions";
          }
          {
            name = "Tests";
            path = "examples/tests.cedar";
            tests = "examples/tests.tests.json";
            expected.check = "examples/tests.check.expected";
          }
          {
            name = "Misspelled, and nobody may look";
            path = "examples/error.cedar";
            expected = {
              decisions = "examples/error.decisions";
              policies = "examples/error.policies";
            };
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND MIT AND MIT-0 AND Unicode-3.0 AND Zlib AND ISC AND Apache-2.0 WITH LLVM-exception";
      };
    };
in
{
  flake.engines.cedar = cp.mkEngine "cedar" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      cedar = mkPackage pkgs;
      toolchain = (inputs.rust-overlay.lib.mkRustBin { } pkgs).stable."1.100.1".minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
      };
    in
    {
      toolchains = {
        cedar.source = "https://github.com/cedar-policy/cedar";
        cedar-grammar = {
          source = "https://github.com/cedar-policy/vscode-cedar";
          languages = [ "cedar" ];
          version = grammarRev;
          branch = "main";
        };
      };

      packages = {
        inherit cedar;

        cedar-wasm = pkgs.stdenv.mkDerivation (cedar: {
          pname = "cedar-wasm";
          inherit version;
          src = pkgs.fetchFromGitHub {
            owner = "cedar-policy";
            repo = "cedar";
            rev = "v${version}";
            hash = "sha256-CFXkwcLAPaGCp/oFpf6/BF/q2Z3Eb72hrfdb021g3Z0=";
          };
          cargoDeps = pkgs.rustPlatform.fetchCargoVendor {
            inherit (cedar) src;
            name = "cedar-${version}";
            hash = "sha256-kiCJ2ouq2F0uhufFA0djWoYC21j55e/XuhIbFytFdnI=";
          };
          nativeBuildInputs = [
            toolchain
            pkgs.rustPlatform.cargoSetupHook
          ];
          postPatch = ''
            cp -r --no-preserve=mode ${root}/engine playground
            substituteInPlace Cargo.toml --replace-fail '"cedar-wasm",' '"cedar-wasm", "playground",'
          '';
          postConfigure = "cargo update --offline --workspace";
          env = {
            CARGO_PROFILE_RELEASE_OPT_LEVEL = "s";
            CARGO_PROFILE_RELEASE_LTO = "fat";
            CARGO_PROFILE_RELEASE_CODEGEN_UNITS = "1";
            CARGO_PROFILE_RELEASE_STRIP = "symbols";
            # The parser calls itself for each level of parentheses: the usual 1 MB ends at some hundred.
            CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS = "-C link-arg=-zstack-size=16777216";
          };
          buildPhase = ''
            cargo build --offline --locked --release --package cedar-playground --target wasm32-unknown-unknown
          '';
          installPhase = ''
            mkdir $out
            cp target/wasm32-unknown-unknown/release/cedar_playground.wasm $out/
          '';
        });

        cedar-notices = import ./_crates/notices.nix { inherit pkgs; } {
          name = "cedar";
          inherit toolchain;
          program = config.packages.cedar-wasm;
          package = "cedar-playground";
        };

        cedar-grammar =
          let
            fetch =
              path: hash:
              pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/cedar-policy/vscode-cedar/${grammarRev}/${path}";
                inherit hash;
              };
          in
          pkgs.runCommand "cedar-grammar" { } ''
            mkdir $out
            cp ${fetch "syntaxes/cedar.tmLanguage.json" "sha256-Hq35eFD/msEGK0lV0Rh1yDAGj+f7zwKKZSRNYwsZKi0="} $out/cedar.tmLanguage.json
            cp ${fetch "LICENSE" "sha256-CeipvOyAZxBGUsFoaFqwkx54aPnIKEtm9a5u2uXxEws="} $out/cedar.tmLanguage.LICENSE.txt
            cp ${fetch "NOTICE" "sha256-FlXty7L3pDBIQuqzepxN9oCDWqez8cHaeCNgGoaPFqw="} $out/cedar.tmLanguage.NOTICE.txt
          '';

        cedar-worker = config.npmTask {
          name = "cedar-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            (root + "/world")
            ../../languages/answers.ts
            ../../languages/beside.ts
            ../../languages/columns.ts
            ../../languages/show.ts
            ../../languages/text.ts
            tests.shared
          ];
          nativeBuildInputs = [ pkgs.wasm-bindgen-cli_0_2_117 ];
          script = ''
            wasm-bindgen --target no-modules --no-typescript --out-dir $TMPDIR/glue \
              ${config.packages.cedar-wasm}/cedar_playground.wasm
            node languages/cedar/build.ts $TMPDIR/glue/cedar_playground.js $TMPDIR/worker
            cp $TMPDIR/glue/cedar_playground_bg.wasm $TMPDIR/worker/
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        cedar-conformance = cp.checkLanguage pkgs cedar {
          invalid.text = "permit (principal, action, resource)\n";
          diagnostic.text = "permit (principal, action, resource)\nwhen { resource.ownr == principal };\n";
          hover = {
            text = "permit (principal, action, resource);\n";
            line = 0;
            character = 10;
            contains = "represents a user, service, or other identity";
          };
          completion = {
            text = "permit (principal, action, resource)\nwhen { resource.priv };\n";
            line = 1;
            character = 20;
            label = "private";
          };
          documentContext = {
            text = "permit (principal, action, resource)\nwhen { resource.patient == principal };\n";
            files = [
              {
                name = "schema.cedarschema";
                text = "entity Patient;\nentity Record { patient: Patient };\naction read appliesTo { principal: [Patient], resource: [Record] };\n";
              }
            ];
          };
        };
        cedar-behaviour = config.npmTask {
          name = "cedar-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/cedar/behaviour.check.ts ${cedar}";
        };
      };
    };
}
