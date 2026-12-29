# The package for molecules written in SMILES (languages/smiles, docs/plan.md L104): RDKit, a library of
# cheminformatics in C++, by the WebAssembly build that the RDKit project puts on npm:
#
#   packages.smiles             the package directory: manifest.json, the worker, RDKit, the grammar and
#                               the examples, with their licences
#   packages.smiles-worker      worker.js, the worker bundled
#   checks.smiles-conformance   the conformance kit: errors, hover, completion, every example
#   checks.smiles-behaviour     the places of the atoms, marked groups, the words of each error and the fixes,
#                               and the verdicts of a page's tests (languages/smiles/behaviour.check.ts)
#
# What is pinned and why: RDKit's npm package, by version and hash (_npm-tarballs.nix).
#
# Licences: RDKit BSD-3-Clause. Its build (Code/MinimalLib/docker in RDKit's repository) links CoordGen and
# RingDecomposerLib (BSD-3-Clause), InChI (MIT), FreeType (FTL) with the font Telex (OFL-1.1), Eigen
# (MPL-2.0), Boost (BSL-1.0), Better Enums (BSD-2-Clause), zlib (Zlib) and Emscripten's libraries. The npm
# package has no text of them, so each comes from its own project, at the version of that build.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/smiles;
  version = "2026.9.3";

  rdkit =
    pkgs:
    import ./_npm-tarballs.nix { inherit lib pkgs; } "smiles" {
      "@rdkit/rdkit" = {
        inherit version;
        hash = "sha512-95tRQOv/ouVdi132vuLJGiTFhBWkfCM3bTANHWd6l7cBroilbkNfrfpaKiSMuiELy2i98TF1gRnlBTaedbXXqw==";
      };
    };

  # The text of each library's licence.
  licences =
    pkgs:
    let
      release = "https://raw.githubusercontent.com/rdkit/rdkit/Release_2026_09_3";
      emscripten = "${pkgs.emscripten}/share/emscripten";
    in
    lib.mapAttrs (_: { url, hash }: pkgs.fetchurl { inherit url hash; }) {
      rdkit = {
        url = "${release}/license.txt";
        hash = "sha256-2uuNGUUCy880wFw5VBoNAr5lvJutpbiRwZdM0k6fyjA=";
      };
      rdkit-reactions = {
        url = "${release}/Code/GraphMol/ChemReactions/license.txt";
        hash = "sha256-GgtA5jImg9iEShD6dkm9uqszOK/L7Z0hWBednswzBDQ=";
      };
      telex = {
        url = "${release}/Data/Fonts/telex_font_license.txt";
        hash = "sha256-t20uDPYNR9nukBSLsXQKt/E1hqDyxylYYWYeZ9ZVy44=";
      };
      coordgen = {
        url = "https://raw.githubusercontent.com/schrodinger/coordgenlibs/v3.0.2/LICENSE";
        hash = "sha256-sSOxFWagGUoaa9juqqms1HzWhG498X7LpXKkOgZluig=";
      };
      ring-decomposer = {
        url = "https://raw.githubusercontent.com/rareylab/RingDecomposerLib/v1.1.3_rdkit/LICENSE";
        hash = "sha256-UQ0rDGtoWXrBXyJ7OqIuvnBB268NWnA++jMGnouzV2I=";
      };
      inchi = {
        url = "https://raw.githubusercontent.com/IUPAC-InChI/InChI/v1.07.3/LICENSE";
        hash = "sha256-hu08NscOtXgmN0zBSxmcrgn+wgHQfNNppQ/KqZBSRK8=";
      };
      freetype = {
        url = "https://raw.githubusercontent.com/freetype/freetype/VER-2-13-3/docs/FTL.TXT";
        hash = "sha256-CME1dV3ViQOUcPH9u0ANqquqpQ0LNm0Zzr/00imGuqE=";
      };
      eigen = {
        url = "https://gitlab.com/libeigen/eigen/-/raw/3.4.0/COPYING.MPL2";
        hash = "sha256-+rPda9qyJvHAhjCx3ZF+Efy07F4eAg4sFvg6ChOGPoU=";
      };
      boost = {
        url = "https://raw.githubusercontent.com/boostorg/boost/boost-1.87.0/LICENSE_1_0.txt";
        hash = "sha256-yb/3VziSIZPmf6cm+iJVNYcNKqEFn5FFLEEXNihK1WY=";
      };
      better-enums = {
        url = "https://raw.githubusercontent.com/aantron/better-enums/0.11.3/LICENSE.md";
        hash = "sha256-416Pa8L4+h55VunsgI/ny65g2XoKlxgTWtWqXQLQbEk=";
      };
      zlib = {
        url = "https://raw.githubusercontent.com/madler/zlib/v1.3.2/LICENSE";
        hash = "sha256-4y/04A2dlJMFN2NSkdo55+YScDM0v2/ejH8Whv6KRaI=";
      };
    }
    // {
      musl = (import ./_musl.nix { inherit pkgs; }).emscripten;
      libcxx = "${emscripten}/system/lib/libcxx/LICENSE.TXT";
      emscripten = "${emscripten}/LICENSE";
    };

  tests = import ./_tests.nix;
  diagnostics = "application/vnd.playground.diagnostics+json";
  # The longest molecule takes a quarter of a second here, and more on a phone: the default after a change is 2 s.
  timeoutMs = 10000;
  outputs = [
    {
      id = "structure";
      title = "Structure";
      triggers = [
        "run"
        "change"
        "demand"
      ];
      needs = "position";
      follow = "cursor";
      inherit timeoutMs;
      kinds = [
        "image/svg+xml"
        "text/plain"
        diagnostics
      ];
    }
    {
      id = "properties";
      title = "Properties";
      triggers = [
        "run"
        "change"
      ];
      inherit timeoutMs;
      kinds = [
        "application/vnd.playground.table+json"
        "text/plain"
        diagnostics
      ];
    }
    (tests.output timeoutMs)
  ];

  example = file: name: {
    inherit name;
    path = "examples/${file}.smi";
    expected = {
      structure = "examples/${file}.structure";
      properties = "examples/${file}.properties";
    };
  };

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) smiles-worker;
    in
    cp.mkLanguage pkgs {
      id = "smiles";
      src = pkgs.runCommand "playground-smiles-files" { } ''
        mkdir -p $out/examples
        cp ${smiles-worker}/worker.js ${root}/smiles.tmLanguage.json $out/
        cp ${(rdkit pkgs).directory}/@rdkit/rdkit/dist/RDKit_minimal.{js,wasm} $out/
        ${lib.concatStrings (
          lib.mapAttrsToList (name: text: "cp ${text} $out/${name}.LICENSE.txt\n") (licences pkgs)
        )}
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/smiles.nix";
            parts = [
              {
                name = "Eigen 3.4.0";
                licence = "MPL-2.0";
                url = "https://gitlab.com/libeigen/eigen/-/tree/3.4.0";
              }
            ];
          }
        } $out/eigen.SOURCE.txt
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "Molecules (SMILES)";
        description = "Molecules written in SMILES, drawn as structural formulas by RDKit, with chosen groups marked, and listed with their formula, mass and other properties. Each atom in a drawing leads to its place in the text. Nothing is looked up: a name is only what the text says. No reactions, and no shapes in three dimensions.";
        aliases = [ ];
        extensions = [ ".smi" ];
        version = "RDKit ${version}";
        grammar = {
          scopeName = "source.smiles";
          path = "smiles.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
          quotes = [ ];
        };
        workers = [
          {
            id = "smiles";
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
                  "RDKit_minimal.js"
                  "RDKit_minimal.wasm"
                ];
                policy = "wasm";
                probes = [ "exceptions" ];
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          (example "kitchen" "Vanilla, cloves, ginger, chillies")
          (example "coffee" "Why coffee keeps you awake")
          (example "writing" "How a molecule is written")
          (example "mirror" "Mirror images")
          (example "mistakes" "Mistakes" // { status = "error"; })
          {
            name = "Tests";
            path = "examples/tests.smi";
            expected.check = "examples/tests.check.expected";
            tests = "examples/tests.tests.smi";
          }
        ];
        license = "(MIT OR Apache-2.0) AND BSD-3-Clause AND BSD-2-Clause AND MIT AND MPL-2.0 AND BSL-1.0 AND FTL AND OFL-1.1 AND Zlib AND Apache-2.0 WITH LLVM-exception AND SunPro";
      };
    };
in
{
  flake.engines.smiles = cp.mkEngine "smiles" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      smiles = mkPackage pkgs;
    in
    {
      inherit (rdkit pkgs) toolchains;

      packages = {
        inherit smiles;
        smiles-worker = config.npmTask {
          name = "smiles-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            ../../languages/areas.ts
            ../../languages/show.ts
            tests.shared
          ];
          script = "node languages/smiles/build.ts $TMPDIR/worker";
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        smiles-conformance = cp.checkLanguage pkgs smiles {
          invalid.text = "CC(C)(C)(C)C\n";
          diagnostic.text = "CC(C)(C)(C)C\n";
          hover = {
            text = "CC(=O)Oc1ccccc1C(=O)O Aspirin\n";
            line = 0;
            character = 1;
            contains = "a carbon atom";
          };
          completion = {
            text = "# find: ";
            line = 0;
            character = 8;
            label = "carboxylic acid";
          };
        };
        smiles-behaviour = config.npmTask {
          name = "smiles-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/smiles/behaviour.check.ts ${smiles}";
        };
      };
    };
}
