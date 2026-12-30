# Python with Manim (languages/python-manim, docs/plan.md L171): the Python package (python.nix, _python/package.nix)
# with ManimGX, which has the Python API of Manim on an engine of its own in Rust. Run shows each scene that a program
# defines as an animation. The program records it in the worker, and the package's own renderer draws it with WebGPU,
# where the site lets this package draw.
#
#   packages.python-manim
#   packages.python-manim-parts     ManimGX's wheel, without what no package here may hold, and the player that its
#                                   engine carries (_python-manim/parts.py)
#   packages.python-manim-module    a zip with languages/python-manim's Python: `_paidia_manim', which shows the
#                                   scenes at the end of a run, and `manim', Manim's name for ManimGX. Whatever a
#                                   program imports of the two names, it is this that Pyodide installs, and ManimGX
#                                   with it
#   packages.python-manim-renderer  renderers/film.js: languages/python-manim/render.ts with the player, its module
#                                   and a font in it, as a renderer's frame can fetch nothing
#   checks.python-manim-conformance the conformance kit with every example
#   checks.python-manim             what a program's scenes become, under Node.js (languages/python-manim/films.check.ts)
#
# The browser's part, the renderer, is in tests/python-manim.spec.ts.
#
# The wheels are PyPI's, each by its hash: ManimGX for Pyodide, isosurfaces and svgelements, which it needs, and the
# fonts that its text is set in. Moving ManimGX is a decision: take the versions that its METADATA asks for, and the
# versions of hypher, hayagriva and two-face that `*.dist-info/sboms' names. FFmpeg's address needs no change.
#
# Licences: ManimGX is MIT. Its wheel carries the texts of the crates, the fonts and FFmpeg in its engine, whose
# licences are in `wheels' below. It says nothing of the data in Typst's crates, so licenses/typst-data.txt does. What
# is under the GPL is a font of New Computer Modern, with an exception for its use in a document.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/python-manim;
  version = "0.1.1";
  kind = "application/vnd.python-manim.film+json";

  inherit (import ./_python/package.nix { inherit lib self cp; })
    mkPackage
    pyodideVersion
    pythonVersion
    ruffVersion
    ;

  examples = [
    {
      file = "fourier";
      name = "A letter drawn by circles";
    }
    {
      file = "area";
      name = "Why the area of a circle is πr²";
    }
    {
      file = "odd";
      name = "Odd numbers make a square";
    }
    {
      file = "downhill";
      name = "A ball rolls downhill";
    }
    {
      file = "hamming";
      name = "Three circles mend a bit";
    }
    {
      file = "planets";
      name = "Venus and Earth draw a flower";
      files = [ "planets.csv" ];
    }
  ];

  # PyPI's wheels, by the names that Pyodide's lock would give them.
  wheels = {
    manimgx = {
      inherit version;
      python = "cp313";
      abi = "abi3";
      platform = "pyemscripten_2026_0_wasm32";
      sha256 = "ef8255890eeaa7281f15afe40c727b5df94199020003f5b698bf18aae94f92ae";
    };
    isosurfaces = {
      version = "0.1.2";
      sha256 = "525a49ba93f4dbc35303cd2faf30976af0f99d9274cfa2787aec016b8ef96c64";
    };
    svgelements = {
      version = "1.9.6";
      python = "py2.py3";
      sha256 = "8a5cf2cc066d98e713d5b875b1d6e5eeb9b92e855e835ebd7caab2713ae1dcad";
    };
    manimgx_fonts = {
      version = "2026.9.26.post1";
      sha256 = "e5e21178263ddec3eef9414d2b52a1c90ac01062d3e9067460f3359f854c3e17";
    };
  };
  fetch =
    pkgs: pname:
    let
      wheel = wheels.${pname};
      python = wheel.python or "py3";
    in
    pkgs.fetchPypi (
      wheel
      // {
        inherit pname python;
        format = "wheel";
        dist = python;
      }
    );

  dataIn =
    pkgs:
    import ./_typst/data.nix { inherit pkgs; } {
      holder = "ManimGX's engine (manimgx/_engine.abi3.so in its wheel)";
      hypher = {
        version = "0.1.8";
        hash = "sha256-atJUOTeKyLPnMSxtoINDwJf7OoFqU/DiFpUgqO4Z1D8=";
      };
      two-face = {
        version = "0.4.5";
        hash = "sha256-Vb5vmPkR31zsyVJ12Vt1qRbD9O+18N0yLH+DWmCu3qs=";
      };
      hayagriva = "0.10.1";
    };

  source = "https://github.com/academa-labs/manimgx/releases/download/v${version}/manimgx-${version}-source.tar.xz";

  package =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system})
        python-manim-module
        python-manim-parts
        python-manim-renderer
        ;
      data = dataIn pkgs;
      # A wheel with its files stored, which makes the download smaller (docs/plan.md L95).
      stored =
        pname:
        pkgs.runCommand "${pname}.whl" { nativeBuildInputs = [ pkgs.python3 ]; } ''
          python3 -I ${./_stored-zip.py} ${fetch pkgs pname} $out
        '';
      pure = pname: ids: {
        inherit (wheels.${pname}) version;
        inherit ids;
        file = "${pname}-${wheels.${pname}.version}-py3-none-any.whl";
        wheel = stored pname;
        imports = [ pname ];
        depends = [ ];
      };
    in
    mkPackage pkgs {
      more = {
        id = "python-manim";
        depends = [
          "numpy"
          "Pillow"
          "typing-extensions"
        ];
        wheels = {
          manim = {
            inherit version;
            file = "manim-${version}.zip";
            wheel = python-manim-module;
            imports = [
              "manim"
              "manimgx"
            ];
            depends = [ "manimgx" ];
            # This repository's own.
            ids = [ ];
          };
          manimgx = {
            inherit version;
            file = "manimgx-${version}-cp313-abi3-pyemscripten_2026_0_wasm32.whl";
            wheel = "${python-manim-parts}/manimgx.whl";
            imports = [ ];
            depends = [
              "isosurfaces"
              "manimgx-fonts"
              "numpy"
              "pillow"
              "svgelements"
              "typing-extensions"
            ];
            ids = [
              "MIT"
              "Apache-2.0"
              "BSD-2-Clause"
              "BSD-3-Clause"
              "BSL-1.0"
              "Bitstream-Vera"
              "CC0-1.0"
              "GPL-3.0-or-later WITH Font-exception-2.0"
              "LGPL-2.1-or-later"
              "LPPL-1.3c"
              "LicenseRef-W3C-Document"
              "OFL-1.1"
              "Unicode-3.0"
              "Zlib"
            ];
          };
          isosurfaces = pure "isosurfaces" [ "MIT" ];
          svgelements = pure "svgelements" [ "MIT" ];
          manimgx-fonts = pure "manimgx_fonts" [ "OFL-1.1" ];
        };
        modules = [
          {
            name = "ManimGX";
            modules = [
              "manimgx"
              "manim"
            ];
          }
        ];
        notices.typst-data = {
          inherit (data) ids;
          text = data.notice;
        };
        kinds = [ kind ];
        files = python-manim-renderer;
        examples = root + "/examples";
        module = "modules/languages/python-manim.nix";
        parts = [
          {
            name = "FFmpeg 9.0.2, in ManimGX ${version}";
            licence = "LGPL-2.1-or-later";
            url = source;
          }
          {
            name = "NewCM10-Regular, a font of New Computer Modern, in ManimGX ${version}";
            licence = "GPL-3.0-or-later WITH Font-exception-2.0";
            url = [
              source
              "https://ctan.org/pkg/newcomputermodern"
            ];
          }
          {
            name = "The other fonts of New Computer Modern, in ManimGX ${version}";
            licence = "LPPL-1.3c";
            url = "https://ctan.org/pkg/newcomputermodern";
          }
        ]
        ++ data.parts;
        source = {
          name = "Python with Manim";
          description =
            "Animations that explain mathematics. ManimGX ${version} has the Python API of Manim and draws with WebGPU. "
            + "Run shows each scene that a program defines, on a site that lets this package draw. "
            + "Python 3.14 is run by Pyodide and checked by ty, and numpy and Pillow are there. "
            + "Not there: `Graph`, the shapes made of others such as `Union`, files with a film, and what Python lacks in a browser.";
          aliases = [
            "manim"
            "manimgx"
          ];
          version = "ManimGX ${version}, Python ${pythonVersion}, Pyodide ${pyodideVersion}, ty (Ruff ${ruffVersion})";
          renderers = [
            {
              inherit kind;
              module = "renderers/film.js";
              policy = "wasm";
            }
          ];
          examples = map (
            example:
            {
              inherit (example) name;
              path = "examples/${example.file}.py";
              expected = "examples/${example.file}.expected";
            }
            // lib.optionalAttrs (example ? files) {
              files = map (path: {
                inherit path;
                source = "examples/${path}";
              }) example.files;
            }
          ) examples;
        };
      };
    };
in
{
  flake.engines.python-manim = cp.mkEngine "python-manim" (pkgs: { }: package pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      python-manim = package pkgs;
      data = dataIn pkgs;
    in
    {
      toolchains.manimgx = {
        source = "https://github.com/academa-labs/manimgx";
        languages = [ "python-manim" ];
        inherit version;
      };

      packages = {
        inherit python-manim;

        python-manim-parts =
          pkgs.runCommand "python-manim-parts" { nativeBuildInputs = [ pkgs.python3 ]; }
            ''
              mkdir $out
              python3 -I ${./_python-manim/parts.py} ${fetch pkgs "manimgx"} ${data.hypherSource}/tries $out ${
                lib.concatMapStringsSep " " (
                  file: "${lib.removePrefix "hyph-" (lib.removeSuffix ".tex" file)}.bin"
                ) (lib.attrValues data.leftOut)
              }
            '';

        python-manim-module =
          pkgs.runCommand "python-manim-module.zip" { nativeBuildInputs = [ pkgs.python3 ]; }
            ''
              mkdir manim
              cp ${root + "/manim.py"} manim/__init__.py
              cp ${root + "/films.py"} _paidia_manim.py
              touch manim/py.typed
              touch -d 1980-01-02 manim/* manim _paidia_manim.py
              python3 -I -m zipfile -c packed.zip manim _paidia_manim.py
              python3 -I ${./_stored-zip.py} packed.zip $out
            '';

        # The player draws nothing without a font, and all it would write are its own controls, which are not
        # shown (render.ts): a font of one digit is enough.
        python-manim-renderer = config.npmTask {
          name = "python-manim-renderer";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
          ];
          nativeBuildInputs = [ pkgs.python3Packages.fonttools ];
          script = ''
            pyftsubset ${pkgs.dejavu_fonts}/share/fonts/truetype/DejaVuSansMono.ttf --text=0 \
              --notdef-outline --no-hinting --name-IDs=0,1,2,3,4,5,6,13,14 --output-file=$TMPDIR/font.ttf
            node languages/python-manim/build.ts ${config.packages.python-manim-parts}/player.{js,wasm} \
              $TMPDIR/font.ttf $TMPDIR/renderer
          '';
          installPhase = "cp -r $TMPDIR/renderer $out";
        };
      };

      checks = {
        python-manim-conformance = cp.checkLanguage pkgs python-manim {
          diagnostic.text = "from manim import *\n\nCircle(radius=\"one\")\n";
          hover = {
            text = "from manim import *\n\nsquare = Square()\nsquare.rotate(PI)\n";
            line = 3;
            character = 9;
            contains = "rotate";
          };
          completion = {
            text = "import manimgx as m\n\nm.Squ\n";
            line = 2;
            character = 5;
            label = "Square";
          };
          waits.text = ''
            import asyncio
            print("one")
            await asyncio.sleep(0.1)
            print("two")
          '';
        };

        python-manim = config.npmTask {
          name = "python-manim";
          full = true;
          files = [
            ../../languages/sessions.ts
            ../../languages/trace.ts
            (root + "/films.check.ts")
          ];
          script = "node languages/python-manim/films.check.ts ${python-manim}";
        };
      };
    };
}
