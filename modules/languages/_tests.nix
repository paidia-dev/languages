# A page's tests in a language (docs/plan.md L67), for the modules of the languages that have them:
#
#   output timeoutMs    the output `check'; the limit is that of one test, and of the compiler before
#                       the first: 20 s, or more where a slow compiler comes first
#   example extension   the example "Tests": examples/tests.<extension>, what it prints, its tests and
#                       their verdicts
#   shared              the files of languages/ that a worker with `check' imports
#   check config { id, package, directory ? id, arguments ? "", task ? config.npmTask }
#                       checks.<id>-tests: languages/<directory>/tests.check.ts on the package
{
  output = timeoutMs: {
    id = "check";
    title = "Tests";
    tests = true;
    triggers = [ "run" ];
    kinds = [
      "application/vnd.playground.verdicts+json"
      "application/vnd.playground.diagnostics+json"
    ];
    inherit timeoutMs;
  };

  example = extension: {
    name = "Tests";
    path = "examples/tests.${extension}";
    expected = {
      run = "examples/tests.expected";
      check = "examples/tests.check.expected";
    };
    tests = "examples/tests.tests.${extension}";
  };

  shared = ../../languages/checks.ts;

  check =
    config:
    {
      id,
      package,
      directory ? id,
      arguments ? "",
      # `config.remoteTask', for a package that runs on a remote.
      task ? config.npmTask,
    }:
    task {
      name = "${id}-tests";
      full = true;
      files = [
        ../../languages/tests.check.ts
        (../../languages + "/${directory}/tests.check.ts")
      ];
      script = "node languages/${directory}/tests.check.ts ${package} ${arguments}";
    };
}
