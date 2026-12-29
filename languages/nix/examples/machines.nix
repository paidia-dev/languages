# Three machines from one description: what they share stands once, and
# `//` puts on top of it what is special about each.
let
  common = {
    timezone = "Europe/Lisbon";
    editor = "vim";
    backup = "daily";
  };

  machines = {
    laptop.wifi = true;
    server.backup = "hourly";
    camera = {
      editor = "none";
      backup = "never";
    };
  };
  complete = name: own: common // own // { hostname = "${name}.home"; };
in
builtins.mapAttrs complete machines
