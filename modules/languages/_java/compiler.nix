# teavm-javac's library (`dist.zip'), built from its source with its own Gradle recipe
# (`:compiler:createDist'), called by modules/languages/java.nix. Its dependencies
# (TeaVM and ASM as published on Maven Central) are locked in deps.json; write that
# file again after a move:
#
#   $(nix build .#java-compiler.mitmCache.updateScript --no-link --print-out-paths)
{
  lib,
  stdenvNoCC,
  fetchFromGitHub,
  fetchurl,
  fetchzip,
  gradle_9,
  jdk25_headless,
  zip,
  unzip,
}:
let
  rev = "b89345ad7448692ca06fc5e77dfef96eccdbea88";
  # `jdk.revision' of its gradle.properties: OpenJDK 25.
  jdkRevision = "6c48f4ed707bf0b15f9b6098de30db8aae6fa40f";
  teavmVersion = "0.17.1";
  gradle = gradle_9.override { java = jdk25_headless; };

  # As ./deps.json locks it, whose list names each jar's sources too.
  teavmSource =
    module:
    let
      maven = "https://repo.maven.apache.org/maven2";
    in
    fetchurl {
      url = "${maven}/org/teavm/teavm-${module}/${teavmVersion}/teavm-${module}-${teavmVersion}-sources.jar";
      hash =
        (lib.importJSON ./deps.json).${maven}."org/teavm#teavm-${module}/${teavmVersion}/sources".jar;
    };

  # The part of OpenJDK its recipe compiles (javac, the API, and the build's tools), and the
  # classes of its library that a program gets in place of TeaVM's: ./openjdk.sha256.
  jdkSource = fetchzip {
    name = "openjdk-javac-source";
    url = "https://github.com/openjdk/jdk25u/archive/${jdkRevision}.tar.gz";
    postFetch = ''
      cd $out
      mkdir ../kept
      cp --parents -r LICENSE ADDITIONAL_LICENSE_INFO ASSEMBLY_EXCEPTION make/langtools/tools \
        src/jdk.compiler/share src/java.compiler/share src/jdk.internal.opt/share \
        src/java.base/share/classes/jdk/internal/jmod ../kept/
      sed 's/^[^ ]*  //' ${./openjdk.sha256} | xargs -d '\n' cp --parents -t ../kept
      cd ..
      rm -r $out
      mv kept $out
    '';
    hash = "sha256-Qii3ACvXSHOsFhmp/bJzJiVV6L+dU/553LuYiP50jAw=";
  };
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "teavm-javac";
  version = "0-unstable-2026-11-22";

  src = fetchFromGitHub {
    owner = "konsoletyper";
    repo = "teavm-javac";
    inherit rev;
    hash = "sha256-fA7bViTXCZ7v2zB0cHfLo8p+GUD9vQT3+gwEik2OFMM=";
  };

  # What a program needs and does not get:
  #   stdin     the class library's `System.in' always fails and its `IO' has no
  #             `readln'. Two classes, `System.in' reading through two imports and
  #             `IO' with its two `readln', join the library that javac types
  #             against and the one a program is linked with. So does the library's
  #             missing `Scanner', with its exception: ./classlib, Apache Harmony's.
  #   patterns  javac fails on two patterns of a record with a primitive component,
  #             and on an enum constant among patterns: TeaVM links both, but three
  #             classes javac names for them are not in the library it reads.
  #   messages  TeaVM's errors come with their places unfilled (`{{m0}}'): the
  #             rendered text is made and not returned.
  #             And javac's have every class's full name, `java.lang.String', where
  #             the command says `String': its own formatter for that is asked.
  #   library   the classes of TeaVM that ./library changes are compiled and read
  #             before its own: by this build, by the module's compilers, in the
  #             two class libraries.
  patches = [
    ./stdin.patch
    ./patterns.patch
    ./messages.patch
    ./library.patch
  ];

  nativeBuildInputs = [
    gradle
    zip
    unzip
  ];

  # ./library has a patch for each thing that TeaVM's compiler or class library does
  # otherwise than Java, with the wrong result it prevents at its top (docs/plan.md
  # L38 lists them). Each applies alone (`-F0': to exactly the lines it was made
  # for), so that one can go when TeaVM has it. Of TeaVM's source, as published
  # beside its jars, only the changed files are compiled here; the jars have HPPC
  # under a name of their own.
  #
  # ./openjdk.sha256 lists the classes of OpenJDK that a program gets where TeaVM's
  # gave other results: compiled as they are, which the hashes hold, and so with the
  # Classpath exception alone. ./openjdk has stubs, a few lines each, of the JDK's
  # inner classes that they call.
  #
  # The module itself is built without Java's checks of null, casts and indices, as
  # its recipe has it: they make it larger and slower, and javac lives off none
  # (docs/plan.md L38). A program is linked with all of them.
  #
  # The recipe downloads the JDK's archive, and keeps one that is there: it gets
  # `jdkSource', so that what is compiled is what the package checks and ships. The
  # archive goes beside `build/', which Gradle empties before a first build.
  # Its page (`ui') is not built.
  postPatch = ''
    mkdir -p teavm/{classlib,core}/src/main/java compiler/src/openjdkStubs
    unzip -q ${teavmSource "classlib"} -d teavm/classlib/src/main/java
    unzip -q ${teavmSource "core"} -d teavm/core/src/main/java
    for patch in ${./library}/*.patch; do
      patch -d teavm -p1 -F0 < "$patch"
    done
    sed -n 's|^+++ b/||p' ${./library}/*.patch | sort -u | while read -r file; do
      install -Dm644 "teavm/$file" "compiler/src/library/java/''${file#*/java/}"
    done
    rm -r teavm
    find compiler/src/library -name '*.java' \
      -exec sed -i 's/com\.carrotsearch\.hppc/org.teavm.hppc/' {} +

    cp -r --no-preserve=mode ${./openjdk} compiler/src/openjdkStubs/java
    (cd ${jdkSource} && sha256sum --quiet -c ${./openjdk.sha256})
    while read -r _ file; do
      install -Dm644 "${jdkSource}/$file" "compiler/src/openjdk/java/''${file#*/classes/}"
    done < ${./openjdk.sha256}

    cp -r ${./classlib} compiler/src/classlibEmu/java/org/teavm/classlib/java/util
    grep -qx 'jdk.revision=${jdkRevision}' <(sed 's/\r$//; $a\' gradle.properties)
    sed -i '/^include "ui"$/d' settings.gradle
    # Its recipe still names 0.17.0, which compiles some loops, `instanceof` and waits wrongly.
    substituteInPlace gradle/libs.versions.toml --replace-fail \
      'teavm = "0.17.0"' 'teavm = "${teavmVersion}"'
    substituteInPlace javac/build.gradle --replace-fail \
      'dest layout.buildDirectory.file("jdk-' 'dest layout.projectDirectory.file("jdk-'
    cp -r --no-preserve=mode ${jdkSource} jdk25u-${jdkRevision}
    zip -q -r javac/jdk-${jdkRevision}.zip jdk25u-${jdkRevision}
    rm -r jdk25u-${jdkRevision}
  '';

  mitmCache = gradle.fetchDeps {
    pkg = finalAttrs.finalPackage;
    data = ./deps.json;
  };
  __darwinAllowLocalNetworking = true;
  gradleFlags = [ "-Dfile.encoding=utf-8" ];
  gradleBuildTask = ":compiler:createDist";
  gradleUpdateTask = ":compiler:createDist";
  doCheck = false;

  installPhase = ''
    runHook preInstall
    mkdir $out
    unzip -q compiler/build/distributions/dist.zip -d $out
    runHook postInstall
  '';

  passthru = {
    inherit
      jdkSource
      jdkRevision
      rev
      teavmVersion
      ;
    # TeaVM's reader of a program's debug information, which gives an exception
    # its places: in TeaVM's published jar, not in the distribution.
    deobfuscator = fetchurl {
      url = "https://repo.maven.apache.org/maven2/org/teavm/teavm-wasm-gc-deobfuscator/${teavmVersion}/teavm-wasm-gc-deobfuscator-${teavmVersion}.jar";
      hash = "sha256-3mUHiQfScXxtmGm8v22WeiE1Lvr/5B0CnMKk9W4bT3k=";
    };
  };

  meta = {
    description = "OpenJDK's javac and TeaVM in one WebAssembly module";
    homepage = "https://github.com/konsoletyper/teavm-javac";
    license = with lib.licenses; [
      asl20
      gpl2Only
      classpathException20
    ];
  };
})
