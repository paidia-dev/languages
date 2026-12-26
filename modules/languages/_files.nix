# The files beside the code in a language that reads them (docs/plan.md L91), for the modules of those
# languages:
#
#   shared              the file of languages/ that a worker imports to say what is wrong in one
#   check config { id, package, directory ? id, arguments ? "" }
#                       checks.<id>-files: languages/<directory>/files.check.ts on the package
{
  shared = ../../languages/beside.ts;

  check =
    config:
    {
      id,
      package,
      directory ? id,
      arguments ? "",
    }:
    config.npmTask {
      name = "${id}-files";
      full = true;
      files = [
        ../../languages/files.check.ts
        (../../languages + "/${directory}/files.check.ts")
      ];
      script = "node languages/${directory}/files.check.ts ${package} ${arguments}";
    };
}
