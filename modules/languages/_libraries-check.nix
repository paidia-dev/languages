# `checks.<id>-libraries', the same for every language (docs/plan.md L61):
#
#   import ./_libraries-check.nix { inherit config lib pkgs; } {
#     language = "lua";
#     package = self.engines.lua pkgs { … };   # with a published library and one of the site's own
#     program = "…"; prints = "…";             # uses both
#     hidden = 0;                              # how many of its first lines are the page's own
#     hover."inspect({" = "…";                 # what a hover there says
#     completion."greeting." = "hello";        # a name offered after that text
#     missing = { program; message; };         # an import that is not there
#     refused = [ { package; message; } ];     # packages that must not build, and what stops them
#     remote = false;                          # whether it runs on a remote (modules/dev/remote.nix)
#   }
#
# languages/libraries.check.ts runs the program and asks the editor. A refused package's build of
# its libraries (`package.libraries') must fail with `paidia: <id>: <message>'. `sites' of the check are
# all these packages, for the binary cache (modules/dev/cache.nix).
{
  config,
  lib,
  pkgs,
}:
{
  language,
  package,
  refused,
  remote ? false,
  ...
}@args:
(if remote then task: config.remoteTask (task // { inherit package; }) else config.npmTask) {
  name = "${language}-libraries";
  full = true;
  passthru.sites = [ package ] ++ map (one: one.package) refused;
  files = [
    ../../languages/libraries.check.ts
    ../../tests/remote.ts
  ];
  script = ''
    ${lib.concatMapStrings (
      { package, message }:
      ''
        log=${pkgs.testers.testBuildFailure package.libraries}/testBuildFailure.log
        grep -F ${lib.escapeShellArg "paidia: ${language}: ${message}"} $log || { cat $log; exit 1; }
      ''
    ) refused}
    node languages/libraries.check.ts ${package} ${
      pkgs.writeText "${language}-libraries-case.json" (
        builtins.toJSON {
          inherit (args)
            program
            prints
            hover
            completion
            missing
            ;
          hidden = args.hidden or 0;
        }
      )
    }
  '';
}
