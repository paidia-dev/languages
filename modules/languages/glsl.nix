# The GLSL package (languages/glsl, docs/plan.md L172): a fragment shader, drawn by the browser's own WebGL and
# read by Khronos' compiler.
#
#   packages.glsl             the package directory: manifest.json, the workers, the two tools, the grammar, the
#                             examples and the licences
#   packages.glsl-tools       glslang and SPIRV-Cross for the browser (_glsl/tools.nix)
#   packages.glsl-workers     lsp.js and run.js, the workers bundled
#   checks.glsl-conformance   the conformance kit: errors, hover, completion, every example. Node.js draws nothing:
#                             that a picture is right, tests/glsl.spec.ts asks
#
# The compiler that draws is the browser's, and no part of the package. glslang and SPIRV-Cross are nixpkgs', so they
# move with its lock.
#
# Licences: glslang is BSD-3-Clause, with parts under BSD-2-Clause, MIT, MIT-Khronos-old and Apache-2.0, its
# preprocessor also under NVIDIA's terms (AML-glslang), and a parser that Bison wrote. SPIRV-Cross is used under
# Apache-2.0. Emscripten adds musl and LLVM's C++ library. The grammar is this repository's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/glsl;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      kinds = [
        "application/vnd.playground.canvas+json"
        "image/png"
        "text/plain"
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      params = [
        {
          id = "time";
          title = "Time (seconds)";
          type = "number";
          default = 0;
          minimum = 0;
          maximum = 3600;
        }
      ];
      # From the last picture, for a program that moves.
      timeoutMs = 20000;
    }
    {
      id = "translated";
      title = "Translated";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.code+json"
        "text/plain"
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      options = [
        {
          id = "language";
          title = "Shading language";
          values = [
            {
              id = "hlsl";
              title = "HLSL";
            }
            {
              id = "metal";
              title = "Metal";
            }
            {
              id = "spirv";
              title = "SPIR-V";
            }
          ];
        }
      ];
      timeoutMs = 10000;
    }
  ];

  example = file: name: {
    inherit name;
    path = "examples/${file}.glsl";
  };

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) glsl-tools glsl-workers;
      worker = id: serves: files: {
        inherit id;
        serves = [ serves ];
        variants = [
          {
            runtime = "wasm";
            entry = "${id}.js";
            files = [
              "${id}.js"
              "glslang.js"
              "glslang.wasm"
            ]
            ++ files;
            policy = "wasm";
          }
        ];
      };
    in
    cp.mkLanguage pkgs {
      id = "glsl";
      src = pkgs.runCommand "playground-glsl-files" { } ''
        mkdir $out
        cp ${glsl-workers}/* ${root}/glsl.tmLanguage.json $out/
        cp ${glsl-tools}/*.{js,wasm} ${glsl-tools}/licences/* $out/
        cp -r ${root}/examples $out/
        cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE.txt
        cp ${pkgs.emscripten}/share/emscripten/system/lib/libcxx/LICENSE.TXT $out/libcxx.LICENSE.txt
        cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE.txt
      '';
      source = {
        name = "GLSL";
        description = "Shaders in GLSL, the language of graphics cards: a few lines give each pixel its colour, and your own card draws the picture through the browser's WebGL. With `mainImage`, `iTime` and `iMouse` as on Shadertoy, or as a whole shader with `main`. The errors are those of Khronos' compiler glslang, as you type, and the shader can be read in HLSL, Metal and SPIR-V. Fragment shaders only: no textures, no second pass and no sound.";
        aliases = [ "frag" ];
        extensions = [
          ".glsl"
          ".frag"
        ];
        version = "ES 3.00, glslang ${glsl-tools.version}";
        grammar = {
          scopeName = "source.glsl";
          path = "glsl.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "//";
            block = [
              "/*"
              "*/"
            ];
          };
          quotes = [ ];
          indentUnit = "  ";
        };
        workers = [
          (worker "lsp" "lsp" [ ])
          # The translator to HLSL and Metal loads when a reader first asks for one.
          (worker "run" "outputs" [
            {
              path = "spirv-cross.js";
              lazy = true;
            }
            {
              path = "spirv-cross.wasm";
              lazy = true;
            }
          ])
        ];
        inherit outputs;
        examples = [
          (example "aurora" "Northern lights")
          (example "soap" "Soap bubbles")
          (example "pawn" "A chess pawn by a lamp")
          (example "torch" "A torch in a painted cave")
          (example "lava" "A lava lamp")
          (example "lamps" "Three lamps")
          (example "grey" "One grey")
          {
            name = "1 is not 1.0";
            path = "examples/point.glsl";
            expected.run = "examples/point.expected";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND BSD-3-Clause AND BSD-2-Clause AND MIT AND MIT-Khronos-old AND AML-glslang AND Apache-2.0 AND (GPL-3.0-or-later WITH Bison-exception-2.2) AND Apache-2.0 WITH LLVM-exception AND SunPro";
      };
    };
in
{
  flake.engines.glsl = cp.mkEngine "glsl" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      glsl = mkPackage pkgs;
    in
    {
      toolchains = {
        glslang = {
          languages = [ "glsl" ];
          inherit (pkgs.glslang) version;
          source = "https://github.com/KhronosGroup/glslang";
        };
        spirv-cross = {
          languages = [ "glsl" ];
          inherit (pkgs.spirv-cross) version;
          source = "https://github.com/KhronosGroup/SPIRV-Cross";
          tag = "vulkan-sdk-*";
        };
      };

      packages = {
        inherit glsl;
        glsl-tools = pkgs.callPackage ./_glsl/tools.nix { };
        glsl-workers = config.npmTask {
          name = "glsl-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/ended.ts
            ../../languages/own-names.ts
            ../../languages/show.ts
          ];
          script = "node languages/glsl/build.ts ${config.packages.glsl-tools.version} $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks.glsl-conformance = cp.checkLanguage pkgs glsl {
        invalid.text = "void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n";
        diagnostic.text = "void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n  fragColor = vec4(1.0, 0.0, 0.0);\n}\n";
        hover = {
          text = "float soft = smoothstep(0.0, 1.0, 0.5);\n";
          line = 0;
          character = 15;
          contains = "soft edge";
        };
        completion = {
          text = "float a = smo";
          line = 0;
          character = 13;
          label = "smoothstep";
        };
      };
    };
}
