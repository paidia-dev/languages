# ClojureScript's own compiler, compiled to JavaScript for the ClojureScript package
# (modules/languages/clojurescript.nix, docs/plan.md L41):
#
#   runtime.js      cljs.core and the libraries a program can require
#   compiler.js     cljs.js, the self-hosted compiler, and the libraries' macros
#   libraries.json  what the compiler knows of each library
#
# ClojureScript on the JVM compiles them with the Closure compiler's simple optimizations, which
# keep every name (languages/clojurescript/engine/build.clj); then the compiler, under Node.js,
# compiles the macros (pack.ts). Each library is its release from Maven Central, a jar of sources,
# unmodified; the versions of ClojureScript's own dependencies are the ones its release names, but
# for Clojure's, the newest. clojurescript.LICENSES.txt names what the files hold and carries the
# licences' texts.
{
  lib,
  stdenvNoCC,
  fetchurl,
  writeText,
  jdk21_headless,
  nodejs,
  unzip,
  engine,
}:
let
  jar =
    group: name: version: hash:
    fetchurl {
      url = "https://repo1.maven.org/maven2/${
        lib.replaceStrings [ "." ] [ "/" ] group
      }/${name}/${version}/${name}-${version}.jar";
      inherit hash;
    };

  version = "1.12.145";
  clojureVersion = "1.12.8";
  closureLibrary = "0.0-20250515-f04e4c0e";
  toolsReader = "1.5.2";
  transitCljs = "0.8.280";
  transitJs = "0.8.874";

  clojurescript =
    jar "org.clojure" "clojurescript" version
      "sha256-zIeVo/egI41Ke2lBO5acsS7YzLepmR6eBtEHdD+NVec=";
  clojure =
    jar "org.clojure" "clojure" clojureVersion
      "sha256-f70jN+NKxXy1AdGyI4yiVEU14s1i3icdOAD40q/P/7c=";
  closure =
    jar "org.clojure" "google-closure-library" closureLibrary
      "sha256-RRzDKmiXRIySWpxyM4p6VzqHS9PaCzhe2ofoHAYNfho=";
  jars = [
    clojurescript
    clojure
    closure
    (jar "org.clojure" "google-closure-library-third-party" closureLibrary
      "sha256-SZqLXub/xjYyvedFqYAjlnp6Zsy2rXZBESH7J0XY06M="
    )
    (jar "com.google.javascript" "closure-compiler" "v20250820"
      "sha256-Fx0kNU/+fc03j+Tfsw5Gc4WTkfTaEacLoE/awN1NgtI="
    )
    (jar "org.clojure" "tools.reader" toolsReader "sha256-y5btDv3wuLw2JjLLdAZ+8iX2sD8/R4yLpEGC9qF6N7Y=")
    (jar "org.clojure" "spec.alpha" "0.5.238" "sha256-lM2ZtupjlkHzevSGCmQ7btOZ7lqL5dcXz/C2Y8jXUHc=")
    (jar "org.clojure" "core.specs.alpha" "0.4.74"
      "sha256-63OsCM9JuoQMiLpnvu8RM2ylVDM9lAiAjXiUbg/rnds="
    )
    # The format of what the compiler knows of a library.
    (jar "com.cognitect" "transit-cljs" transitCljs
      "sha256-FXrUww5BYhTCmZe68m3tJ30FxLQyGWd9KxADyAFoHBo="
    )
    (jar "com.cognitect" "transit-js" transitJs "sha256-rW5L0taVVl2nnrWAIMlmXSKFDWs5y4b4Mwu22ju/CQk=")
    (jar "com.cognitect" "transit-java" "1.0.362" "sha256-62hXPUbdqFYBzGPZscKH/rXonnbpJQLoJu/QoyP3y1Q=")
    (jar "com.fasterxml.jackson.core" "jackson-core" "2.8.7"
      "sha256-JW/zQRirKS0bTz7k0sPl5fD2CdjgfFforR9RxG1Pu0Y="
    )
    (jar "org.msgpack" "msgpack" "0.6.12" "sha256-4JymXYUgSI6ApdxCaEior8z9QPSi6zuWRgQlldO9m14=")
    (jar "com.googlecode.json-simple" "json-simple" "1.1.1"
      "sha256-TmlpaJK4i0HFXUmrL9zCHurZK/VKzFiMAFBZbDt1GZw="
    )
    (jar "org.javassist" "javassist" "3.18.1-GA" "sha256-P7cSMa/QmLsPk/Xrl6qCkcjQVWN5El5Zb5Lsj5RMYWI=")
  ];

  # The jars under this licence do not hold its text.
  eclipse = fetchurl {
    url = "https://raw.githubusercontent.com/spdx/license-list-data/v3.27.0/text/EPL-1.0.txt";
    hash = "sha256-89jcSUvi5+qc0xrC+5AuNdzn/4GBubMNBYYbR8M5yyU=";
  };

  notice = writeText "notice" ''
    runtime.js, compiler.js and libraries.json are compiled from these, unmodified, and from
    languages/clojurescript/engine of https://github.com/paidia-dev/languages.

    Under the Eclipse Public License 1.0, with their sources at the addresses given:

      ClojureScript ${version}   https://github.com/clojure/clojurescript/tree/r${version}
      tools.reader ${toolsReader}       https://github.com/clojure/tools.reader/tree/v${toolsReader}
      Clojure ${clojureVersion}           https://github.com/clojure/clojure/tree/clojure-${clojureVersion}
                               (the macros of clojure.template)

    Under the Apache License 2.0:

      Google Closure Library ${closureLibrary}
                               https://github.com/clojure/clojurescript-closure-library
      transit-cljs ${transitCljs}     https://github.com/cognitect/transit-cljs
      transit-js ${transitJs}       https://github.com/cognitect/transit-js
  '';
in
stdenvNoCC.mkDerivation {
  pname = "clojurescript-page";
  inherit version;
  src = engine;
  nativeBuildInputs = [
    jdk21_headless
    nodejs
    unzip
  ];

  buildPhase = ''
    runHook preBuild
    java -Dclojure.main.report=stderr -XX:ActiveProcessorCount=$NIX_BUILD_CORES \
      -cp src:${lib.concatStringsSep ":" jars} \
      clojure.main build.clj built
    mkdir sources
    unzip -q ${clojurescript} 'cljs/*' 'clojure/*' -d sources
    unzip -q ${clojure} clojure/template.clj -d sources
    node pack.ts built sources out
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    install -Dm444 out/* -t $out
    {
      cat ${notice}
      cat ${eclipse}
      printf '\n%s\n\n' "--------------------------------"
      unzip -p ${closure} LICENSE
    } > $out/clojurescript.LICENSES.txt
    runHook postInstall
  '';
  passthru = { inherit clojureVersion toolsReader; };
}
