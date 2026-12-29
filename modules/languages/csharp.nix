# The C# language package (languages/csharp, docs/plan.md L53), and the parts it shares with F#
# (languages/_dotnet, _dotnet/default.nix):
#
#   packages.csharp            the package directory: manifest.json, the two workers, .NET, the
#                              compiler, the grammar and the examples, with their licences
#   engines.csharp pkgs { libraries ? [ ]; sources ? { }; id ? ; name ? ; aliases ? ; }
#                              the package with libraries (_dotnet/package.nix)
#   packages.csharp-compiler   compiler.wasm: Roslyn, its services for editors, ILSpy's
#                              disassembler and the server on them (languages/csharp/server)
#   packages.csharp-licenses   the notices of all that is in the package
#   packages.dotnet-runtime    the runtime and the class library
#   packages.dotnet-workers    lsp.js, run.js and dotnet.js, and the two grammars
#   packages.dotnet-tools      the shell functions the builds use
#   packages.dotnet-native     the same with `native`, which runs a program with the SDK
#   checks.csharp-conformance  the conformance kit: diagnostics, hover, completion, every example
#   checks.csharp-input        `Console.ReadLine`, `args`, and one run after another
#                              (languages/_dotnet/input.check.ts)
#   checks.csharp-behaviour    what a page's program may expect beyond the examples
#                              (languages/csharp/behaviour.check.ts)
#   checks.csharp-results      programs that print the same here and with the native .NET
#                              (languages/_dotnet/results.check.ts, languages/csharp/checks)
#   checks.csharp-libraries    a published library and one of the site's own, and two that do not
#                              build (languages/_dotnet/libraries.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), each with a compiler of its own:
#   lsp   diagnostics, hover, completion, signatures, references, rename and formatting, by Roslyn's own
#         services; and the imports that a type of .NET's library needs (languages/_dotnet/imports.ts)
#   run   `run`, which starts a program in a .NET runtime of its own, and `il`
# Two, not one, so that a program that never ends restarts the runner and not the editor.
#
# Roslyn is taken from the SDK's own `dotnet format`, which holds its services for editors too, and
# the disassembler from ILSpy, both as nixpkgs builds them.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/csharp;

  diagnostics = "application/vnd.playground.diagnostics+json";
  code = "application/vnd.playground.code+json";

  example = name: file: {
    inherit name;
    path = "examples/${file}.cs";
    expected = "examples/${file}.expected";
  };

  mkPackage = import ./_dotnet/package.nix { inherit lib self cp; } {
    id = "csharp";
    extension = ".cs";
    compile = "csc";
    source = {
      name = "C#";
      description = "C# 15 in your browser: Roslyn, .NET's own compiler, and .NET 11 with its whole class library, on Microsoft's build for WebAssembly. A page has one thread: tasks take turns, and new Thread, processes and the network do not exist there.";
      aliases = [
        "cs"
        "c-sharp"
      ];
      extensions = [ ".cs" ];
      version = "15";
      grammar.scopeName = "source.cs";
      editor = {
        comments = {
          line = "//";
          block = [
            "/*"
            "*/"
          ];
        };
        quotes = [
          "\""
          "'"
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
        (example "What to cook with what is there: LINQ" "fridge")
        (example "A chat bot: list patterns" "bot")
        (example "Four backups, two at a time: tasks" "tasks")
        (example "A loan, paid back: decimal" "loan")
        (
          example "Input: hours worked" "input"
          // {
            stdin = "examples/input.stdin";
          }
        )
        (example "An unhandled exception: a stop with a slip" "exception" // { status = "error"; })
      ];
      license = "(MIT OR Apache-2.0) AND MIT AND Apache-2.0 AND Apache-2.0 WITH LLVM-exception AND BSD-2-Clause AND BSD-3-Clause AND Zlib AND Unicode-3.0 AND ICU AND CC0-1.0 AND HPND AND LicenseRef-RFC-3492 AND LicenseRef-Public-Domain AND SunPro";
    };
  };
in
{
  flake.engines.csharp = cp.mkEngine "csharp" mkPackage;

  perSystem =
    { config, pkgs, ... }:
    let
      dotnet = import ./_dotnet {
        inherit pkgs;
        inherit (config) nodejs;
      };
      csharp = mkPackage pkgs { };
    in
    {
      toolchains.dotnet = {
        source = "https://github.com/dotnet/runtime";
        languages = [
          "csharp"
          "fsharp"
        ];
        version = dotnet.runtimeVersion;
      };

      packages = {
        dotnet-tools = dotnet.tools;
        dotnet-native = dotnet.native;
        dotnet-runtime = dotnet.runtime;

        dotnet-workers = config.npmTask {
          name = "dotnet-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) ../../languages/_dotnet)
            ../../languages/ended.ts
            ../../languages/gather.ts
            ../../languages/nested.ts
          ];
          script = ''
            node languages/_dotnet/build.ts $TMPDIR/workers
            node languages/_dotnet/bundle.ts ${dotnet.unpacked}/native $TMPDIR/workers
            for id in csharp fsharp; do node languages/_dotnet/grammar.ts $id $TMPDIR/workers/$id; done
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        csharp-compiler = dotnet.compiler "csharp" {
          build = ''
            format=$bin/DotnetTools/dotnet-format
            libraries="$(ls $format/Microsoft.CodeAnalysis{,.CSharp}{,.Workspaces,.Features}.dll) \
              $(ls $format/System.Composition.{AttributedModel,Convention,Hosting,Runtime,TypedParts}.dll) \
              $format/Humanizer.dll $format/Microsoft.DiaSymReader.dll $format/Microsoft.CodeAnalysis.Scripting.dll \
              $(ls $references/analyzers/dotnet/cs/System.Text.{RegularExpressions.Generator,Json.SourceGeneration}.dll) \
              ${pkgs.ilspycmd}/lib/ilspycmd/ICSharpCode.Decompiler.dll"
            csc -target:library -out:Server.dll -r:$host/Playground.dll $(refer $libraries) ${root + "/server"}/*.cs $shared/*.cs
          '';
          flags = "-x ${root + "/trim.xml"} --substitutions ${root + "/stubs.xml"} --disable-opt unusedinterfaces";
          finish = ''
            program Parts.dll ${root + "/parts"}/Parts.cs
            $sdk/dotnet Parts.dll files/Microsoft.CodeAnalysis{,.CSharp}.{Workspaces,Features}.dll > files/services.txt
          '';
        };

        csharp-licenses = import ./_dotnet/licenses.nix {
          inherit pkgs dotnet;
          language = "csharp";
        };

        inherit csharp;
      };

      checks =
        import ./_dotnet/checks.nix {
          inherit lib config pkgs;
          id = "csharp";
          package = csharp;
          engine = mkPackage;
          libraries = {
            libraries = [
              (pkgs.fetchurl {
                url = "https://api.nuget.org/v3-flatcontainer/newtonsoft.json/13.0.4/newtonsoft.json.13.0.4.nupkg";
                hash = "sha256-8JCB1FdAW681qXP6DFDWvycu1oPyVoxaYgpJ2pUvZSk=";
              })
            ];
            sources.shop = root + "/libraries/shop";
          };
        }
        // {
          csharp-conformance = cp.checkLanguage pkgs csharp {
            invalid.text = "int x = \"one\";\n";
            diagnostic.text = "int x = \"one\";\n";
            definition = {
              text = "Console.WriteLine(Double(2));\nint Double(int n) => 2 * n;\n";
              line = 0;
              character = 20;
              target = {
                line = 1;
                character = 4;
              };
            };
            hover = {
              text = "Console.WriteLine(1);\n";
              line = 0;
              character = 10;
              contains = "WriteLine";
            };
            completion = {
              text = "var words = new List<string>();\nwords.Ad\n";
              line = 1;
              character = 8;
              label = "Add";
            };
          };
        };
    };
}
