# The licences of the crates in a WebAssembly module that its project has built (notices.nix), read from the source
# of the same release. Nothing is compiled.
#
#   import ./_crates/released.nix { inherit pkgs; } {
#     name, toolchain, package, source ?   as for notices.nix
#     version, owner, repo, hash           the release on GitHub, tagged `v<version>'
#     cargoHash                            the hash of its crates together
#     changes ?                            attributes of the derivation, such as a phase that mends a file
#   }
{ pkgs }:
{
  name,
  toolchain,
  package,
  source ? "",
  version,
  owner,
  repo,
  hash,
  cargoHash,
  changes ? { },
}:
import ./notices.nix { inherit pkgs; } {
  inherit
    name
    toolchain
    package
    source
    ;
  program = pkgs.stdenv.mkDerivation (
    crate:
    {
      pname = "${name}-source";
      inherit version;
      src = pkgs.fetchFromGitHub {
        inherit owner repo hash;
        rev = "v${version}";
      };
      cargoDeps = pkgs.rustPlatform.fetchCargoVendor {
        inherit (crate) src;
        name = "${name}-${version}";
        hash = cargoHash;
      };
      nativeBuildInputs = [
        toolchain
        pkgs.rustPlatform.cargoSetupHook
      ];
    }
    // changes
  );
}
