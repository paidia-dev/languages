# The Typst language package (languages/typst, the framework's docs/plan.md D47): Typst's own compiler
# in the browser. Run shows the document as SVG pages; the editor gets Typst's errors and
# warnings with ranges, and hover and completion from `typst-ide`; the text output has the words of
# the pages, which are pictures (docs/plan.md L89); the outline lists the headings.
#
#   engines.typst pkgs { fonts ? …, extraFonts ? [ ], fontAliases ? …, mathFont ? "STIX Two Math"; id ? ; name ? ; aliases ? }
#       The package directory built by `lib.mkLanguage'.
#         fonts    a list of `{ package, files, license, licenseText, notice }': the font
#                  files to ship (names inside `package'/share/fonts), their SPDX licence,
#                  its text and a copyright line. The default is the set below.
#         extraFonts  more such fonts, for a script that those lack: Typst takes them for each
#                  character that a document's own font does not have.
#         fontAliases  a list of `[ name family ]': the family's fonts also answer to `name'.
#                  Typst's own defaults (Libertinus Serif for text, DejaVu Sans Mono for
#                  code, New Computer Modern Math for formulas) are fonts the repository
#                  may not ship, so a document that sets no font resolves them to ours.
#         mathFont the family name of a font in `fonts' with a MATH table, or null. It
#                  is aliased as "New Computer Modern Math". With null a formula is an
#                  error, and the formula example is left out of the package.
#   packages.typst           that, with the defaults
#   packages.typst-wasm      typst_playground.wasm, languages/typst built by crane for
#                            wasm32-unknown-unknown, with the list of its crates
#   packages.typst-worker    server.js (wasm-bindgen's glue, then glue.js) and the module
#   packages.typst-grammar   Shiki's Typst grammar, from tinymist, with its licence
#   checks.typst-conformance the conformance kit: an error, hover, completion, every example
#   checks.typst-examples    the examples again, and what Typst says and draws (languages/typst/check.ts)
#   checks.typst-tests       `cargo test', natively
#   checks.typst-wasm-bindgen
#                            wasm-bindgen-cli, which writes the glue, is the version
#                            Cargo.lock records
#
# How it works (languages/typst/src): the crate implements Typst's `World' with the document
# as the main file, the files beside it by name, and the package's
# fonts. Nothing reads a file system, a package registry or the clock. `typst::compile'
# lays the document out; `typst-svg' draws each page; `typst-ide' answers hover and
# completion.
#
# What is pinned and why:
#   - typst, typst-ide, typst-layout and typst-svg are `=0.15.1' (crates.io, Apache-2.0);
#     Cargo.lock holds every crate by hash.
#   - The compiler is rust-overlay's stable 1.100.1 with the wasm32 target (typst needs 1.92).
#   - wasm-bindgen is `=0.2.130', the version nixpkgs' wasm-bindgen-cli has; the build
#     fails if they differ.
#   - typst's `fonts' feature (the Libertinus, New Computer Modern and DejaVu fonts, all
#     under the SIL Open Font License) is off, so none of those is in the module.
#
# Fonts: Typst draws nothing without fonts. The package ships Caladea (Apache-2.0) for text,
# Open Sans (Apache-2.0) as a sans, Go Mono (BSD-3-Clause) for code and STIX Two Math
# (OFL-1.1, which the author allowed for fonts, 2026-12-02) for formulas (the framework's
# docs/plan.md D47), and Libertinus Mono (OFL-1.1) for the mark of a nested list, which the others lack.
#
# Licences: Typst and its crates are Apache-2.0, MIT, BSD, Zlib, Unicode-3.0 and alike
# (typst.THIRD-PARTY-NOTICES.txt names every crate the module links, with its licence and its text).
# typst-assets' data for HTML and MathML export is CC0, BSD-3-Clause and the W3C Document licence.
# The data of other crates has licences of its own (typst-data.NOTICE.txt, _typst/notices.py): the
# citation styles CC-BY-SA-3.0, the hyphenation patterns the LPPL, the LGPL-2.1 (Hungarian), MIT and
# alike, the syntax definitions MIT, Apache-2.0 and alike. The grammar is tinymist's (Apache-2.0).
# The fonts' notices are in fonts.NOTICE.txt and licenses/, and their licences join the
# manifest's.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/typst;
  base = lib.importJSON (root + "/source.json");

  lock = builtins.fromTOML (builtins.readFile (root + "/Cargo.lock"));
  locked = name: (lib.findFirst (p: p.name == name) null lock.package).version;

  patterns = "https://github.com/typst/hypher/tree/v${locked "hypher"}/patterns";
  # Hyphenation patterns that stay out, by hypher's feature and their file there: a text in such a
  # language is set without hyphens. Slovak's are under the GPL-2.0-or-later, which hypher's own licence
  # does not say.
  patternsLeftOut = {
    slovak = "hyph-sk.tex";
  };

  # Fonts the repository may ship, and the names Typst's defaults resolve to.
  defaultFonts = pkgs: [
    {
      package = pkgs.caladea;
      files = [
        "Caladea-Regular.ttf"
        "Caladea-Bold.ttf"
        "Caladea-Italic.ttf"
        "Caladea-BoldItalic.ttf"
      ];
      license = "Apache-2.0";
      licenseText = "${pkgs.spdx-license-list-data.text}/text/Apache-2.0.txt";
      notice = "Caladea, Copyright (c) 2012 Huerta Tipografia";
    }
    {
      package = pkgs.open-sans;
      files = [
        "OpenSans-Regular.ttf"
        "OpenSans-Bold.ttf"
        "OpenSans-Italic.ttf"
        "OpenSans-BoldItalic.ttf"
      ];
      license = "Apache-2.0";
      licenseText = "${pkgs.spdx-license-list-data.text}/text/Apache-2.0.txt";
      notice = "Open Sans, Digitized data copyright 2010-2011, Google Corporation";
    }
    {
      package = pkgs.go-font;
      files = [
        "Go-Mono.ttf"
        "Go-Mono-Bold.ttf"
        "Go-Mono-Italic.ttf"
        "Go-Mono-Bold-Italic.ttf"
      ];
      license = "BSD-3-Clause";
      licenseText = "${pkgs.go-font}/share/doc/go-font/LICENSE";
      notice = "Go Mono, Copyright (c) 2016 Bigelow & Holmes Inc.";
    }
    {
      package = pkgs.stix-two;
      files = [ "STIXTwoMath-Regular.otf" ];
      license = "OFL-1.1";
      licenseText = "${pkgs.spdx-license-list-data.text}/text/OFL-1.1.txt";
      notice = "STIX Two Math, Copyright 2001-2021 The STIX Fonts Project Authors";
    }
    {
      # Small, and the one here with `‣', the mark of a list in a list.
      package = pkgs.libertinus;
      files = [ "LibertinusMono-Regular.otf" ];
      license = "OFL-1.1";
      licenseText = "${pkgs.spdx-license-list-data.text}/text/OFL-1.1.txt";
      notice = "Libertinus Mono, Copyright 2012-2024 The Libertinus Project Authors";
    }
  ];
  defaultAliases = [
    [
      "Libertinus Serif"
      "Caladea"
    ]
    [
      "DejaVu Sans Mono"
      "Go Mono"
    ]
  ];

  mkTypstEngine =
    pkgs:
    {
      fonts ? defaultFonts pkgs,
      extraFonts ? [ ],
      fontAliases ? defaultAliases,
      mathFont ? "STIX Two Math",
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) typst-grammar typst-notices typst-worker;

      allFonts = fonts ++ extraFonts;
      fontFiles = lib.concatMap (f: f.files) allFonts;
      licenses = lib.unique (map (f: f.license) allFonts);
      examples = builtins.filter (e: mathFont != null || e.path != "examples/formula.typ") base.examples;

      source = base // {
        workers = [
          (
            let
              w = builtins.head base.workers;
              v = builtins.head w.variants;
            in
            w
            // {
              variants = [
                (
                  v
                  // {
                    files = v.files ++ [ "fonts.json" ] ++ map (f: "fonts/${f}") fontFiles;
                  }
                )
              ];
            }
          )
        ];
        inherit examples;
        license = lib.concatStringsSep " AND " (
          lib.unique ((lib.splitString " AND " base.license) ++ licenses)
        );
      };

      fontsJson = pkgs.writeText "typst-fonts.json" (
        builtins.toJSON {
          aliases =
            fontAliases
            ++ lib.optional (mathFont != null) [
              "New Computer Modern Math"
              mathFont
            ];
        }
      );

      installFont = f: ''
        for name in ${lib.escapeShellArgs f.files}; do
          cp --no-preserve=mode "$(find ${f.package}/share/fonts -name "$name" | head -n 1)" $out/fonts/
        done
        cp -f --no-preserve=mode ${f.licenseText} $out/licenses/${f.license}.txt
        echo ${lib.escapeShellArg "${f.notice} (${f.license})"} >> $out/fonts.NOTICE.txt
      '';

      src = pkgs.runCommand "playground-typst-files" { } ''
        mkdir -p $out/examples $out/fonts $out/licenses
        cp ${typst-worker}/server.js ${typst-worker}/typst_playground_bg.wasm $out/
        cp ${typst-notices}/* $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/typst.nix";
            parts = [
              {
                name = "Hungarian's hyphenation patterns, in hypher ${locked "hypher"}";
                licence = "LGPL-2.1-only";
                url = patterns;
              }
              {
                name = "Hyphenation patterns of other languages, in hypher ${locked "hypher"}, as typst-data.NOTICE.txt says";
                licence = "LPPL-1.3c";
                url = patterns;
              }
              {
                name = "Citation styles and locales, in hayagriva ${locked "hayagriva"}";
                licence = "CC-BY-SA-3.0";
                url = [
                  "https://github.com/citation-style-language/styles"
                  "https://github.com/citation-style-language/locales"
                ];
              }
            ];
            crates = typst-notices;
          }
        } $out/typst.SOURCE.txt
        cp ${typst-grammar}/typst.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "typst" ])} $out/typst.tmLanguage.LICENSE
        cp ${fontsJson} $out/fonts.json
        ${lib.concatMapStrings installFont allFonts}
        ${lib.concatMapStrings (path: "cp ${root + "/${path}"} $out/${path}\n") (
          lib.concatMap (e: [ e.path ] ++ map (f: f.source) (e.files or [ ])) examples
        )}
      '';
    in
    cp.mkLanguage pkgs {
      id = "typst";
      inherit src source;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.typst' (modules/playgrounds.nix).
  flake.engines.typst = cp.mkEngine "typst" mkTypstEngine;

  perSystem =
    { config, pkgs, ... }:
    let
      typst = mkTypstEngine pkgs { };

      rustBin = inputs.rust-overlay.lib.mkRustBin { } pkgs;
      toolchain = rustBin.stable."1.100.1".minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
      };
      craneLib = (inputs.crane.mkLib pkgs).overrideToolchain toolchain;

      crateSource = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions [
          (root + "/Cargo.toml")
          (root + "/Cargo.lock")
          (root + "/.cargo")
          (root + "/src")
        ];
      };

      cargoVendorDir = craneLib.vendorCargoDeps {
        src = crateSource;
        overrideVendorCargoPackage =
          p: drv:
          if p.name == "hypher" then
            drv.overrideAttrs (_: {
              postPatch = lib.concatMapStrings (feature: ''
                substituteInPlace Cargo.toml --replace-fail '    "${feature}",' ""
              '') (lib.attrNames patternsLeftOut);
            })
          else
            drv;
      };
      # The patterns with their notices: the crate has them compiled only.
      hypherSource = pkgs.fetchzip {
        url = "https://github.com/typst/hypher/archive/refs/tags/v${locked "hypher"}.tar.gz";
        hash = "sha256-atJUOTeKyLPnMSxtoINDwJf7OoFqU/DiFpUgqO4Z1D8=";
      };

      commonArgs = {
        pname = "typst-playground";
        version = "0.1.0";
        src = crateSource;
        inherit cargoVendorDir;
        strictDeps = true;
      };
      wasmArgs = commonArgs // {
        doCheck = false;
        CARGO_BUILD_TARGET = "wasm32-unknown-unknown";
        # `.cargo/config.toml' sets the target's rustflags, which `CARGO_BUILD_RUSTFLAGS' would not
        # override: this variable replaces them, so it repeats them (D74 of the framework).
        CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS = "-C link-arg=-zstack-size=16777216 ${
          cp.rustRemapFlags { inherit toolchain cargoVendorDir; }
        }";
      };

      lockedBindgen = locked "wasm-bindgen";
    in
    {
      toolchains.typst.source = "https://github.com/typst/typst";

      packages = {
        inherit typst;

        typst-wasm = craneLib.mkCargoDerivation (
          wasmArgs
          // {
            cargoArtifacts = craneLib.buildDepsOnly wasmArgs;
            buildPhaseCargoCommand = "cargoWithProfile build --lib";
            doInstallCargoArtifacts = false;
            installPhaseCommand = ''
              mkdir $out
              cp target/wasm32-unknown-unknown/release/typst_playground.wasm $out/
            '';
          }
        );

        typst-notices =
          let
            crates = import ./_crates/notices.nix { inherit pkgs; } {
              name = "typst";
              inherit toolchain;
              program = config.packages.typst-wasm;
            };
            acknowledgements = pkgs.fetchurl {
              url = "https://raw.githubusercontent.com/CosmicHorrorDev/two-face/v${locked "two-face"}/generated/acknowledgements_full.md";
              hash = "sha256-Vb5vmPkR31zsyVJ12Vt1qRbD9O+18N0yLH+DWmCu3qs=";
            };
          in
          pkgs.runCommand "typst-notices"
            {
              nativeBuildInputs = [ pkgs.python3 ];
              passthru = { inherit (crates) sources; };
            }
            ''
              mkdir $out
              python3 -I ${./_typst/notices.py} ${crates}/typst.THIRD-PARTY-NOTICES.txt \
                ${hypherSource}/patterns ${acknowledgements} ${pkgs.spdx-license-list-data.text}/text $out \
                ${lib.escapeShellArgs (lib.attrValues patternsLeftOut)}
            '';

        # wasm-bindgen writes the glue; it must be the version of the crate the module was
        # built with. Its warning that the module has no `target_features' section is about
        # `strip = true' in Cargo.toml, and harmless.
        typst-worker = pkgs.runCommand "typst-worker" { nativeBuildInputs = [ pkgs.wasm-bindgen-cli ]; } ''
          [ "$(wasm-bindgen --version)" = "wasm-bindgen ${lockedBindgen}" ] || {
            echo "wasm-bindgen-cli is $(wasm-bindgen --version), Cargo.lock has ${lockedBindgen}" >&2
            exit 1
          }
          mkdir work $out
          wasm-bindgen --target no-modules --no-typescript --out-dir work \
            ${config.packages.typst-wasm}/typst_playground.wasm
          cat work/typst_playground.js ${root + "/glue.js"} > $out/server.js
          cp work/typst_playground_bg.wasm $out/
        '';

        typst-grammar = config.npmTask {
          name = "typst-grammar";
          sources = config.fileSets.npm;
          files = [
            (root + "/grammar.ts")
          ];
          script = "node languages/typst/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
      };

      checks = {
        typst-conformance = cp.checkLanguage pkgs typst {
          diagnostic.text = "= A heading\n#let x = 1 + \"two\"\n";
          invalid.text = "= A heading\n#let x = (1, 2\n";
          definition = {
            text = "#let double(n) = 2 * n\n#double(2)\n";
            line = 1;
            character = 3;
            target = {
              line = 0;
              character = 5;
            };
          };
          hover = {
            text = "#lorem(5)\n";
            line = 0;
            character = 3;
            contains = "blind text";
          };
          completion = {
            text = "#let value = 1\n#val\n";
            line = 1;
            character = 4;
            label = "value";
          };
          documentContext = {
            text = "#import \"words.typ\": hello\n\n#hello\n";
            files = [
              {
                name = "words.typ";
                text = "#let hello = [Hello]\n";
              }
            ];
          };
        };

        typst-examples = config.npmTask {
          name = "typst-examples";
          full = true;
          files = [
            (root + "/check.ts")
            (root + "/examples")
          ];
          script = "node languages/typst/check.ts ${typst} languages/typst/examples";
        };

        typst-tests = craneLib.cargoTest (
          commonArgs
          // {
            cargoArtifacts = craneLib.buildDepsOnly commonArgs;
          }
        );

        typst-wasm-bindgen =
          pkgs.runCommand "check-typst-wasm-bindgen" { nativeBuildInputs = [ pkgs.wasm-bindgen-cli ]; }
            ''
              [ "$(wasm-bindgen --version)" = "wasm-bindgen ${lockedBindgen}" ] || {
                echo "wasm-bindgen-cli is $(wasm-bindgen --version), Cargo.lock has ${lockedBindgen}" >&2
                exit 1
              }
              grep -q '^wasm-bindgen = "=${lockedBindgen}"$' ${root}/Cargo.toml
              touch $out
            '';
      };
    };
}
