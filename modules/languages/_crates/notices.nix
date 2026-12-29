# The licences of what a Rust program links, for its package: every crate, and Rust's standard library
# (notices.py says what is in them). A derivation of its own, so that a change here compiles nothing.
#
#   import ./_crates/notices.nix { inherit pkgs; } {
#     name        <name>.THIRD-PARTY-NOTICES.txt, the file it writes
#     toolchain   the Rust toolchain, of rust-overlay
#     program ?   the derivation, by crane, that compiles it. Without one, the standard library alone.
#     manifest ?  its Cargo.toml in the source, `Cargo.toml'
#     package ?   its name, in a workspace that has no package at the top
#     source ?    the address of the program's own source, if a licence of its own crates asks for it
#     target ?    `wasm32-unknown-unknown'
#   }
#
# The output is a directory with that file. Its output `sources' says where the source of each crate is that
# asks for it (MPL-2.0, GPL), for `crates' of _source.nix.
{ pkgs }:
{
  name,
  toolchain,
  program ? null,
  manifest ? "Cargo.toml",
  package ? "",
  source ? "",
  target ? "wasm32-unknown-unknown",
}:
let
  scripts = pkgs.runCommand "crate-notices-scripts" { } ''
    mkdir $out
    cp ${./notices.py} $out/notices.py
    cp ${../_cc/notices.py} $out/source_notices.py
  '';
  write = metadata: ''
    mkdir -p $out $sources
    ${pkgs.python3}/bin/python3 ${scripts}/notices.py \
      ${pkgs.spdx-license-list-data.text}/text \
      ${toolchain.availableComponents.rust-src}/lib/rustlib/src/rust/library \
      ${toolchain}/share/doc/rust/COPYRIGHT-library.html \
      ${toolchain}/lib/rustlib/${target}/lib \
      $out/${name}.THIRD-PARTY-NOTICES.txt $sources/crates.txt ${metadata}
  '';
  outputs = [
    "out"
    "sources"
  ];
in
if program == null then
  pkgs.runCommand "${name}-notices" { inherit outputs; } (write "")
else
  program.overrideAttrs {
    name = "${name}-notices";
    inherit outputs;
    # No compiled dependency is needed to ask cargo which they are.
    cargoArtifacts = null;
    buildPhase = ''
      cargo metadata --format-version 1 --locked --offline --manifest-path ${manifest} \
        --filter-platform ${target} > metadata.json
    '';
    installPhase = write "metadata.json '${package}' '${source}'";
  }
