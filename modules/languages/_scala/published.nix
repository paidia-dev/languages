# An entry of Scala's `libraries' (modules/languages/scala.nix), for _libraries.nix.
#
#   { dep = "com.lihaoyi::fansi::0.5.1"; hash = "sha256-…"; }
#
# names it as Scala's build tools do, for Scala 3 and Scala.js 1: Maven Central's
# `com.lihaoyi:fansi_sjs1_3:0.5.1'. Coursier fetches it with what it needs, each jar
# with its .pom, in one derivation with the hash. A name with single colons is
# Maven's own. Scala's and Scala.js's own libraries are left out: the package has
# them, at its compiler's version. Anything else is a jar or a directory of jars.
{ lib, pkgs }:
entry:
let
  parts = builtins.match "([^:]+)::([^:]+)::?([^:]+)" entry.dep;
  maven = builtins.match "([^:]+):([^:]+):([^:]+)" entry.dep;
  coordinate =
    if parts != null then
      {
        group = lib.elemAt parts 0;
        name = lib.elemAt parts 1;
        artifact = "${lib.elemAt parts 1}_sjs1_3";
        version = lib.elemAt parts 2;
      }
    else if maven != null then
      {
        group = lib.elemAt maven 0;
        name = lib.head (lib.splitString "_sjs1_" (lib.elemAt maven 1));
        artifact = lib.elemAt maven 1;
        version = lib.elemAt maven 2;
      }
    else
      throw "paidia: scala: ${entry.dep}: a library is named as `org::name::version'";
  own = [
    "org.scala-lang:scala-library"
    "org.scala-lang:scala3-library_3"
    "org.scala-lang:scala3-library_sjs1_3"
    "org.scala-js:scalajs-javalib"
    "org.scala-js:scalajs-library_2.13"
    "org.scala-js:scalajs-scalalib_2.13"
  ];
in
if entry ? dep then
  {
    inherit (coordinate) name version;
    path = "${pkgs.runCommand "scala-${coordinate.name}-${coordinate.version}"
      {
        nativeBuildInputs = [ pkgs.coursier ];
        SSL_CERT_FILE = "${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt";
        outputHashMode = "recursive";
        outputHash = entry.hash or lib.fakeHash;
      }
      ''
        export HOME=$TMPDIR COURSIER_CACHE=$TMPDIR/cache
        cs fetch --no-default --repository central ${
          lib.escapeShellArgs (
            [ "${coordinate.group}:${coordinate.artifact}:${coordinate.version}" ]
            ++ lib.concatMap (library: [
              "--exclude"
              library
            ]) own
          )
        } > jars || {
          echo "paidia: scala: ${coordinate.name}: Maven Central has no ${coordinate.artifact} ${coordinate.version}, or not all it needs"
          exit 1
        }
        while read -r jar; do
          at=$out/''${jar#*/maven2/}
          mkdir -p "$(dirname "$at")"
          cp "$jar" "$at"
          cp "''${jar%.jar}.pom" "''${at%.jar}.pom"
        done < jars
      ''
    }";
  }
else
  {
    name = entry.pname or (lib.removeSuffix ".jar" (baseNameOf "${entry}"));
    path = "${entry}";
  }
