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
  gradle = gradle_9.override { java = jdk25_headless; };

  # The part of OpenJDK its recipe compiles: javac, the API, and the build's tools.
  jdkSource = fetchzip {
    name = "openjdk-javac-source";
    url = "https://github.com/openjdk/jdk25u/archive/${jdkRevision}.tar.gz";
    postFetch = ''
      cd $out
      mkdir ../kept
      cp --parents -r LICENSE ADDITIONAL_LICENSE_INFO ASSEMBLY_EXCEPTION make/langtools/tools \
        src/jdk.compiler/share src/java.compiler/share src/jdk.internal.opt/share \
        src/java.base/share/classes/jdk/internal/jmod ../kept/
      cd ..
      rm -r $out
      mv kept $out
    '';
    hash = "sha256-WMaT9WkfWrNRO6PX/Paqx13TB5HcK8tWrxtKd0WfsUI=";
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
  patches = [
    ./stdin.patch
    ./patterns.patch
    ./messages.patch
  ];

  nativeBuildInputs = [
    gradle
    zip
    unzip
  ];

  # The recipe downloads the JDK's archive, and keeps one that is there: it gets
  # `jdkSource', so that what is compiled is what the package checks and ships. The
  # archive goes beside `build/', which Gradle empties before a first build.
  # Its page (`ui') is not built.
  postPatch = ''
    cp -r ${./classlib} compiler/src/classlibEmu/java/org/teavm/classlib/java/util
    grep -qx 'jdk.revision=${jdkRevision}' <(sed 's/\r$//; $a\' gradle.properties)
    sed -i '/^include "ui"$/d' settings.gradle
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
    inherit jdkSource jdkRevision;
    # TeaVM's reader of a program's debug information, which gives an exception
    # its places: in TeaVM's published jar, not in the distribution.
    deobfuscator = fetchurl {
      url = "https://repo.maven.apache.org/maven2/org/teavm/teavm-wasm-gc-deobfuscator/0.17.0/teavm-wasm-gc-deobfuscator-0.17.0.jar";
      hash = "sha256-LhNjgPgJ2z52qRdVI6jRiPOjWfBfQnDA//Qtcr3D08Q=";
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
