# The file of a release, for the version that you name. A file that is a
# function takes arguments: Nix's option `--argstr` gives a text such as
# 2.4.0, and `--arg` an expression such as `true`.
{
  name ? "app",
  version,
  signed ? false,
}:
let
  file = "${name}-${version}.tar.gz";
in
{
  address = "https://example.org/releases/${version}/${file}";
  signature = if signed then "${file}.asc" else "none";
}
