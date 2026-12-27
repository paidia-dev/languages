# The two simulators of the RISC-V and the MIPS package as JavaScript, called by
# modules/languages/mars.nix: for each `simulator.js', which defines the function `simulator',
# and its licences.
#
# RARS and MARS are Java programs with windows. What is built is their maintained form without
# windows, by Dario Speciale (`rars', `mars' on GitHub, npm's `@specy/rars' and `@specy/mars'),
# from its source: the core and the class that JavaScript calls (`rarsjs', `marsjs'). TeaVM
# compiles their classes to JavaScript (./Link.java). Their own recipe is Maven's, with the same
# compiler and without `strict'; javac and TeaVM's jars (./teavm.json) are all it needs.
#
# The patches mend what gave a wrong result without a word; each has its reasons at its top.
# They apply to exactly the lines they were made for (`-F0').
{
  lib,
  runCommand,
  applyPatches,
  fetchFromGitHub,
  fetchurl,
  jdk25_headless,
}:
let
  teavmVersion = "0.17.1";
  maven = "https://repo.maven.apache.org/maven2";
  jars =
    lib.mapAttrsToList (
      module: hash:
      fetchurl {
        url = "${maven}/org/teavm/teavm-${module}/${teavmVersion}/teavm-${module}-${teavmVersion}.jar";
        inherit hash;
      }
    ) (lib.importJSON ./teavm.json)
    ++ [
      (fetchurl {
        url = "${maven}/com/jcraft/jzlib/1.1.3/jzlib-1.1.3.jar";
        hash = "sha256-ibE2D0Bzgb9h/eQRAZ2MvQCeuxDP9xXzZpAXoDECdWA=";
      })
      (fetchurl {
        url = "${maven}/joda-time/joda-time/2.12.2/joda-time-2.12.2.jar";
        hash = "sha256-jU2AetyOkqg5E9nM1h5jS0kHx42I8wFtBrOz0rR5WgI=";
      })
    ];

  # What of TeaVM's class library is in the files: its own classes, Apache Harmony's (regular
  # expressions, numbers of any size) and data of the Unicode Consortium. Joda-Time, which its
  # notice names, is not.
  raw =
    path: hash:
    fetchurl {
      url = "https://raw.githubusercontent.com/${path}";
      inherit hash;
    };
  library = {
    "teavm.LICENSE.txt" =
      raw "konsoletyper/teavm/${teavmVersion}/LICENSE" "sha256-z8d0m5b2O9McPEK1xHG/dWgUBT6EfBDz6wA0F7xSPTA=";
    "teavm.NOTICE.txt" =
      raw "konsoletyper/teavm/${teavmVersion}/NOTICE" "sha256-bCszcqa+7n+6rUgiSKwPWtKwmdkv8qUowEJhzJwGNvQ=";
    "harmony.NOTICE.txt" =
      raw "apache/harmony/02970cb7227a335edd2c8457ebdde0195a735733/classlib/NOTICE" "sha256-UZbIeydgvihZR4H13d4IFMoYj23rV6N+l7TVlQo3uy0=";
    "unicode.LICENSE.txt" =
      raw "unicode-org/cldr/release-48/LICENSE" "sha256-tMCujvBPcFn5bOW74EZ/n+b22Bu+E1F3Ad/rlh+00LY=";
  };

  simulator =
    {
      name,
      rev,
      hash,
      class,
      patches,
      licenses,
    }:
    let
      src = applyPatches {
        inherit name patches;
        src = fetchFromGitHub {
          owner = "Specy";
          repo = name;
          inherit rev hash;
        };
        patchFlags = [
          "-p1"
          "-F0"
        ];
      };
    in
    runCommand "${name}-simulator"
      {
        nativeBuildInputs = [ jdk25_headless ];
        CLASSPATH = lib.concatStringsSep ":" jars;
        passthru = { inherit src rev; };
      }
      ''
        mkdir classes $out
        find ${src}/${name} ${src}/${name}js -name '*.java' -path '*/src/main/*' > sources
        javac -nowarn -proc:none -encoding UTF-8 -d classes @sources ${./Link.java}
        java -cp "$CLASSPATH:classes" Link . core.js ${class}
        { echo 'var simulator = function (exports) {'; cat core.js; echo '};'; } > $out/simulator.js
        ${lib.concatStrings (lib.mapAttrsToList (file: from: "cp ${from} $out/${file}\n") licenses)}
      '';
in
{
  inherit teavmVersion;
  rars = simulator rec {
    name = "rars";
    rev = "bd1909ca135712fe3e62c38df64419291058671b";
    hash = "sha256-If9vVa+1cDOqdOPUhCOKVzdbL+jQUMz7R5oGx7rDYqw=";
    class = "app.specy.rarsjs.JsRiscV";
    patches = [
      ./rars-numbers.patch
      ./rars-assembler.patch
      ./rars-run.patch
    ];
    licenses = library // {
      "rars.LICENSE.txt" =
        raw "Specy/rars/${rev}/License.txt" "sha256-7j5EfU1bHz7WvIpxk50GY3M4+yR3d7PjtgtiAtBxJlI=";
      # Its floating point is Benjamin Landers's JSoftFloat.
      "jsoftfloat.LICENSE.txt" =
        raw "TheThirdOne/JSoftFloat/d5fa51959ae2c4a29861507977a9af3f32ba9cd0/LICENSE" "sha256-ToeHA+cGtj1jEFiIZyJsQZ4yX1uSg9eIrh71zEcU5LI=";
    };
  };
  mars = simulator rec {
    name = "mars";
    rev = "f97b015625e57bee016d6a3853cb99968d34d515";
    hash = "sha256-pw0Ip6LM6robbtLeZVybkQC0mOcCQciDFp8kqgx7YsE=";
    class = "app.specy.marsjs.JsMips";
    patches = [
      ./mars-instructions.patch
      ./mars-assembler.patch
      ./mars-run.patch
    ];
    licenses = library // {
      "mars.LICENSE.txt" =
        raw "Specy/mars/${rev}/LICENSE.md" "sha256-7j5EfU1bHz7WvIpxk50GY3M4+yR3d7PjtgtiAtBxJlI=";
    };
  };
}
