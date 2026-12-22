# SCI, the Small Clojure Interpreter, compiled to JavaScript for the Clojure package
# (modules/languages/clojure.nix, docs/plan.md L41): sci.js, one classic script that defines
# `page.engine' (languages/clojure/engine/src/page/engine.cljs) on the worker's global.
#
# It is compiled as SCI's documentation and its own script-tag distribution (Scittle) do, by
# ClojureScript with the Closure compiler's advanced optimizations. Each library is its release
# from Maven Central or Clojars, a jar of sources, unmodified; the versions of ClojureScript's own
# dependencies are the ones its release names. sci.configs has no releases: a commit of its
# repository, of which the namespaces for clojure.test, clojure.pprint and Clojure 1.11's
# functions are used. sci.LICENSES.txt names what sci.js holds and carries the licences' texts.
{
  lib,
  stdenvNoCC,
  fetchurl,
  fetchFromGitHub,
  writeText,
  jdk21_headless,
  unzip,
  engine,
}:
let
  jar =
    repository: group: name: version: hash:
    fetchurl {
      url = "${repository}/${
        lib.replaceStrings [ "." ] [ "/" ] group
      }/${name}/${version}/${name}-${version}.jar";
      inherit hash;
    };
  central = jar "https://repo1.maven.org/maven2";
  clojars = jar "https://repo.clojars.org";

  version = "0.15.60";
  clojureVersion = "1.12.8";
  clojurescriptVersion = "1.12.145";
  closureLibrary = "0.0-20250515-f04e4c0e";

  sci = clojars "org.babashka" "sci" version "sha256-7mp4v1FYJrCURxkL9vwalb6Pz+iPHjkQoDfxic5lYow=";
  closure =
    central "org.clojure" "google-closure-library" closureLibrary
      "sha256-RRzDKmiXRIySWpxyM4p6VzqHS9PaCzhe2ofoHAYNfho=";
  jars = [
    sci
    closure
    # SCI's own dependencies.
    (clojars "org.babashka" "sci.impl.types" "0.0.3"
      "sha256-0zHboOBzjDgdc38YUlBw51tj8/Z+/IjTRQ2wDHVf5t4="
    )
    (clojars "borkdude" "edamame" "1.6.44" "sha256-Cn5djZEUa3vtbvWu/PMBA3beRyGutFyGQ5qHZ7+JKBA=")
    (clojars "borkdude" "graal.locking" "0.0.2" "sha256-eFlpdVXBVNcgMM6zRTTPuqcKxLWJhAQdN4ULU733FF4=")
    (central "org.clojure" "tools.reader" "1.5.2" "sha256-y5btDv3wuLw2JjLLdAZ+8iX2sD8/R4yLpEGC9qF6N7Y=")
    # The compiler, which runs on Clojure.
    (central "org.clojure" "clojurescript" clojurescriptVersion
      "sha256-zIeVo/egI41Ke2lBO5acsS7YzLepmR6eBtEHdD+NVec="
    )
    (central "org.clojure" "google-closure-library-third-party" closureLibrary
      "sha256-SZqLXub/xjYyvedFqYAjlnp6Zsy2rXZBESH7J0XY06M="
    )
    (central "com.google.javascript" "closure-compiler" "v20250820"
      "sha256-Fx0kNU/+fc03j+Tfsw5Gc4WTkfTaEacLoE/awN1NgtI="
    )
    (central "org.clojure" "clojure" clojureVersion
      "sha256-f70jN+NKxXy1AdGyI4yiVEU14s1i3icdOAD40q/P/7c="
    )
    (central "org.clojure" "spec.alpha" "0.5.238" "sha256-lM2ZtupjlkHzevSGCmQ7btOZ7lqL5dcXz/C2Y8jXUHc=")
    (central "org.clojure" "core.specs.alpha" "0.4.74"
      "sha256-63OsCM9JuoQMiLpnvu8RM2ylVDM9lAiAjXiUbg/rnds="
    )
  ];

  configs = fetchFromGitHub {
    owner = "babashka";
    repo = "sci.configs";
    rev = "f3ca6e2ddf59f4e79e2f07d977cae416949135c2";
    hash = "sha256-wxwXXhQCd+NzJjqWk98X0nglhYouecIPIytL9o1i8WM=";
  };

  notice = writeText "notice" ''
    sci.js is compiled from these, unmodified, and from languages/clojure/engine of
    https://github.com/paidia-dev/languages. Under the Eclipse Public License 1.0, with their
    sources at the addresses given:

      SCI ${version}                 https://github.com/babashka/sci
      edamame                      https://github.com/borkdude/edamame
      sci.configs                  https://github.com/babashka/sci.configs
      ClojureScript ${clojurescriptVersion}       https://github.com/clojure/clojurescript
      tools.reader                 https://github.com/clojure/tools.reader

    Under the Apache License 2.0:

      Google Closure Library       https://github.com/clojure/clojurescript-closure-library
  '';
in
stdenvNoCC.mkDerivation {
  pname = "sci-page";
  inherit version;
  src = engine;
  nativeBuildInputs = [
    jdk21_headless
    unzip
  ];
  passthru = { inherit clojureVersion clojurescriptVersion; };

  buildPhase = ''
    runHook preBuild
    # The script holds the path of each file it was compiled from, so no store path here.
    cp -r ${configs}/src configs
    java -Dclojure.main.report=stderr -XX:ActiveProcessorCount=$NIX_BUILD_CORES \
      -cp src:${lib.concatStringsSep ":" jars}:configs \
      clojure.main build.clj sci.js cache
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    install -Dm444 sci.js -t $out
    {
      cat ${notice}
      unzip -p ${sci} META-INF/leiningen/org.babashka/sci/LICENSE
      printf '\n%s\n\n' "--------------------------------"
      unzip -p ${closure} LICENSE
    } > $out/sci.LICENSES.txt
    runHook postInstall
  '';
}
