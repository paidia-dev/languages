# A derivation: Nix computes the paths; nothing is built.
let
  hello = derivation {
    name = "hello";
    system = builtins.currentSystem;
    builder = "/bin/sh";
    args = [
      "-c"
      "echo Hello > $out"
    ];
  };
in
{
  inherit hello;
  output = "${hello}";
  # Another derivation that needs it.
  greeting = derivation {
    name = "greeting";
    inherit (hello) system builder;
    args = [
      "-c"
      "read line < ${hello}; echo $line, world > $out"
    ];
  };
}
