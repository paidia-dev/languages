# The checks a .NET package has beside the conformance kit's (modules/languages/csharp.nix,
# fsharp.nix), under Node.js in the world the sandbox frame gives a worker:
#
#   <id>-input       languages/_dotnet/input.check.ts
#   <id>-behaviour   languages/<id>/behaviour.check.ts
#   <id>-results     languages/_dotnet/results.check.ts, with what the SDK itself makes of each
#                    program of languages/<id>/checks
#   <id>-libraries   languages/_dotnet/libraries.check.ts, on the package with a published library
#                    and one of the site's own; and two sets of arguments that must not build
{
  lib,
  config,
  pkgs,
  id,
  package,
  # The arguments of the engine and the program that uses both libraries.
  libraries,
  engine,
}:
let
  root = ../../../languages + "/${id}";
  kit = [
    ../../../languages/_dotnet/check.ts
    ../../../languages/_dotnet/input.check.ts
    ../../../languages/_dotnet/results.check.ts
    ../../../languages/_dotnet/messages.ts
    ../../../languages/_dotnet/libraries.check.ts
    (root + "/behaviour.check.ts")
    ../../../languages/late-lines.check.ts
    (root + "/libraries")
  ];
  task =
    name: script:
    config.npmTask {
      name = "${id}-${name}";
      full = true;
      files = kit;
      inherit script;
    };
  native = pkgs.runCommand "${id}-native-results" { } ''
    source ${config.packages.dotnet-native}
    for program in ${root + "/checks"}/*; do
      printf 'Ada\nxy\nlast' | native $out "$program" one "two words"
    done
  '';
  # A build that fails, and says why.
  refused =
    arguments: said:
    let
      failed = pkgs.testers.testBuildFailure (engine pkgs arguments).libraries;
    in
    ''
      grep -F ${lib.escapeShellArg said} ${failed}/testBuildFailure.log || {
        cat ${failed}/testBuildFailure.log; exit 1
      }
    '';
in
{
  "${id}-input" = task "input" "node languages/_dotnet/input.check.ts ${package}";
  "${id}-behaviour" = task "behaviour" "node languages/${id}/behaviour.check.ts ${package}";
  "${id}-results" =
    task "results" "node languages/_dotnet/results.check.ts ${package} ${root + "/checks"} ${native}";
  "${id}-libraries" = task "libraries" ''
    node languages/_dotnet/libraries.check.ts ${engine pkgs libraries} languages/${id}/libraries
    ${refused {
      libraries = [
        (pkgs.fetchurl {
          url = "https://api.nuget.org/v3-flatcontainer/newtonsoft.json.bson/1.0.3/newtonsoft.json.bson.1.0.3.nupkg";
          hash = "sha256-8FxSdRsyxoALOk8Uy+HzfiIJQq+hJENitbyLG3eGVQs=";
        })
      ];
    } "Newtonsoft.Json.Bson needs the assembly Newtonsoft.Json, which is not there"}
    ${refused { sources.broken = root + "/libraries/broken"; } "error: sources.broken does not compile"}
  '';
}
