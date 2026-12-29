# The F# language package (languages/fsharp, docs/plan.md L53). It shares .NET, the workers and the
# build with C# (languages/_dotnet, _dotnet/default.nix, csharp.nix):
#
#   packages.fsharp            the package directory: manifest.json, the two workers, .NET, the
#                              compiler, F#'s core library, the grammar and the examples, with their
#                              licences
#   engines.fsharp pkgs { libraries ? [ ]; sources ? { }; id ? ; name ? ; aliases ? ; }
#                              the package with libraries (_dotnet/package.nix)
#   packages.fsharp-compiler   compiler.wasm: the F# compiler's own service, ILSpy's disassembler and
#                              the server on them (languages/fsharp/server)
#   packages.fsharp-core       FSharp.Core.dll and its documentation, as the SDK holds them
#   packages.fsharp-licenses   the notices of all that is in the package
#   checks.fsharp-*            as C#'s
#
# Two workers, as C#'s: `lsp` (diagnostics, hover, completion, signatures, references, rename and quick
# fixes), and `run` (`run`, `types`, the signature the compiler infers for the program, and `il`).
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/fsharp;

  diagnostics = "application/vnd.playground.diagnostics+json";
  code = "application/vnd.playground.code+json";

  example = name: file: {
    inherit name;
    path = "examples/${file}.fs";
    expected = "examples/${file}.expected";
  };

  mkPackage =
    pkgs:
    import ./_dotnet/package.nix { inherit lib self cp; } {
      id = "fsharp";
      extension = ".fs";
      compile = "fsc";
      core = "${self.packages.${pkgs.stdenv.hostPlatform.system}.fsharp-core}/FSharp.Core.dll";
      source = {
        name = "F#";
        description = "F# 11 in your browser: its own compiler and core library, and .NET 11 with its whole class library, on Microsoft's build for WebAssembly. A page has one thread: async and tasks take turns, and new Thread, processes and the network do not exist there.";
        aliases = [
          "fs"
          "f-sharp"
        ];
        # Not `.fsx`: a script's directives (`#r`, `#load`) mean nothing to a compiled program.
        extensions = [ ".fs" ];
        version = "11";
        grammar.scopeName = "source.fsharp";
        editor = {
          comments = {
            line = "//";
            block = [
              "(*"
              "*)"
            ];
          };
          indentAfter = [
            "="
            "->"
            "then"
            "else"
            "do"
            "try"
            "finally"
          ];
          indentUnit = "    ";
        };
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
              diagnostics
            ];
            timeoutMs = 60000;
          }
          {
            id = "types";
            title = "Types";
            triggers = [ "change" ];
            kinds = [
              code
              diagnostics
            ];
            timeoutMs = 60000;
          }
          {
            id = "il";
            title = "IL";
            triggers = [ "change" ];
            kinds = [
              code
              diagnostics
            ];
            timeoutMs = 60000;
          }
        ];
        examples = [
          (example "Pounds for kilograms, and units that stop it" "units")
          (
            example "Mendel's peas" "peas"
            // {
              expected = {
                run = "examples/peas.expected";
                types = "examples/peas.types";
              };
            }
          )
          (example "A small language for drums" "expressions")
          (example "The last four seats, sold by an agent" "async")
          (
            example "Your ancestors in the year 1000, from the input" "input"
            // {
              stdin = "examples/input.stdin";
            }
          )
          (example "A result with a letter in it, an exception" "exception" // { status = "error"; })
        ];
        license = "(MIT OR Apache-2.0) AND MIT AND Apache-2.0 AND Apache-2.0 WITH LLVM-exception AND BSD-2-Clause AND BSD-3-Clause AND Zlib AND Unicode-3.0 AND ICU AND CC0-1.0 AND HPND AND PSF-2.0 AND LicenseRef-RFC-3492 AND LicenseRef-Public-Domain AND SunPro";
      };
    } pkgs;
in
{
  flake.engines.fsharp = cp.mkEngine "fsharp" mkPackage;

  perSystem =
    { config, pkgs, ... }:
    let
      dotnet = import ./_dotnet {
        inherit pkgs;
        inherit (config) nodejs;
      };
      fsharp = mkPackage pkgs { };
    in
    {
      packages = {
        inherit (dotnet) fsharp-core;

        fsharp-compiler = dotnet.compiler "fsharp" {
          build = ''
            core_library=${config.packages.fsharp-core}/FSharp.Core.dll
            service=$bin/FSharp/FSharp.Compiler.Service.dll
            fsc --target:library --out:Compiler.dll -r:$core_library -r:$service ${root + "/server"}/Compiler.fs
            libraries="Compiler.dll $service $core_library ${pkgs.ilspycmd}/lib/ilspycmd/ICSharpCode.Decompiler.dll"
            csc -target:library -out:Server.dll -r:$host/Playground.dll $(refer $libraries) ${root + "/server"}/*.cs $shared/*.cs
          '';
        };

        fsharp-licenses = import ./_dotnet/licenses.nix {
          inherit pkgs dotnet;
          language = "fsharp";
        };

        inherit fsharp;
      };

      checks =
        import ./_dotnet/checks.nix {
          inherit lib config pkgs;
          id = "fsharp";
          package = fsharp;
          engine = mkPackage;
          libraries = {
            libraries = [
              (pkgs.fetchurl {
                url = "https://api.nuget.org/v3-flatcontainer/fparsec/1.1.1/fparsec.1.1.1.nupkg";
                hash = "sha256-BFTUFsdUDtPf3Y7YYsIHGnR3SykVeE6MAN3NRHv+Qwc=";
              })
            ];
            sources.shop = root + "/libraries/shop";
          };
        }
        // {
          fsharp-conformance = cp.checkLanguage pkgs fsharp {
            invalid.text = "let x: int = \"one\"\n";
            diagnostic.text = "let x: int = \"one\"\n";
            definition = {
              text = "let square x = x * x\nprintfn \"%d\" (square 3)\n";
              line = 1;
              character = 16;
              target = {
                line = 0;
                character = 4;
              };
            };
            hover = {
              text = "let square x = x * x\nprintfn \"%d\" (square 3)\n";
              line = 1;
              character = 16;
              contains = "square";
            };
            completion = {
              text = "let total = List.su\n";
              line = 0;
              character = 19;
              label = "sum";
            };
          };
        };
    };
}
