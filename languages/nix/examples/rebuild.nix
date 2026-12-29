# Nix names each thing by all that went into it. So it knows, before it
# builds anything, what a new compiler changes and what stays as it is.
let
  make =
    name: from:
    derivation {
      inherit name from;
      system = "x86_64-linux";
      builder = "/bin/sh";
    };

  release = compiler: rec {
    source = make "source" "a folder of code";
    icons = make "icons" "a folder of pictures";
    manual = make "manual" "${source}";
    engine = make "engine" "${source} with ${compiler}";
    window = make "window" "${engine} and ${icons}";
    installer = make "installer" "${window} and ${manual}";
  };

  old = release "gcc 15";
  new = release "gcc 16";
  check = part: now: if now == old.${part} then "kept" else "rebuilt";
in
new
// {
  after_the_update = builtins.mapAttrs check new;
}
