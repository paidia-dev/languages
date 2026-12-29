# Derivations: Nix computes the paths; nothing is built.
let
  # One that runs a line of shell.
  shell =
    name: script:
    derivation {
      inherit name;
      system = builtins.currentSystem;
      builder = "/bin/sh";
      args = [
        "-c"
        script
      ];
    };
in
rec {
  hello = shell "hello" "echo Hello > $out";
  name = shell "name" "echo Ada > $out";
  # It needs the two others, whose paths stand in its script.
  greeting = shell "greeting" "read a < ${hello}; read b < ${name}; echo $a, $b > $out";
  letter = shell "letter" "read a < ${greeting}; read b < ${name}; echo $a! For $b. > $out";
}
