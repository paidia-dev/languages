# The module system of NixOS, on two modules: one declares options, the other sets them.
let
  lib = import <nixpkgs/lib>;

  server =
    { config, lib, ... }:
    {
      options.server = {
        enable = lib.mkEnableOption "the server";
        port = lib.mkOption {
          type = lib.types.port;
          default = 8080;
        };
        url = lib.mkOption { type = lib.types.str; };
      };
      config.server.url = lib.mkIf config.server.enable "http://localhost:${toString config.server.port}";
    };
in
(lib.evalModules {
  modules = [
    server
    {
      server.enable = true;
      server.port = 3000;
    }
  ];
}).config
