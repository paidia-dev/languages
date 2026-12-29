# The module system of NixOS. Each service is a module that opens its
# port, and the list of the firewall is made of all of them.
let
  lib = import <nixpkgs/lib>;

  firewall.options = {
    ports = lib.mkOption { type = lib.types.listOf lib.types.port; };
    monitored = lib.mkEnableOption "a page with the machine's health";
  };
  website.ports = [ 443 ];
  mail.ports = [ 993 ];
  # A module can ask what the others have set.
  monitor =
    { config, lib, ... }:
    {
      ports = lib.mkIf config.monitored [ 9100 ];
    };
  # Change this line.
  mine.monitored = true;

  result = lib.evalModules {
    modules = [
      firewall
      website
      mail
      monitor
      mine
    ];
  };
in
result.config
