/**
 * Checks that the reader's input reaches a PHP program (the `run` output takes
 * `stdin` and `argv`), and what a program sees of the command line around it:
 * its messages with their lines, its exit status, what this build has not. Run by
 * the `php-input` check, under Node.js in the world the sandbox frame gives a
 * worker:
 *
 *   node languages/php/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Ran {
  status: string;
  stdout: string;
  stderr: string;
  /** Each diagnostic as `<line>:<column> <severity> <message>`, from 1. */
  places: string[];
}

/** Runs `text` with the reader's input, as the document `name`. */
async function run(
  text: string,
  input: { stdin?: string; argv?: string[] } = {},
  name = "input",
): Promise<Ran> {
  const uri = pkg.open(text, { uri: `playground:///check/${name}.php` });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const ran: Ran = { status: result.status, stdout: "", stderr: "", places: [] };
  for (const { kind, data } of result.items) {
    if (kind === "text/x-ansi") {
      const { stream, text } = data as { stream: "stdout" | "stderr"; text: string };
      ran[stream] += text;
    } else if (kind === "application/vnd.playground.diagnostics+json")
      for (const d of data as {
        range: { start: { line: number; character: number } };
        severity: number;
        message: string;
      }[])
        ran.places.push(
          `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.severity} ${d.message}`,
        );
  }
  return ran;
}

let failed = 0;
function expect(name: string, got: Ran, want: Partial<Ran>) {
  const wrong = (Object.keys(want) as (keyof Ran)[]).filter(
    (key) => JSON.stringify(got[key]) !== JSON.stringify(want[key]),
  );
  if (wrong.length === 0) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
}

expect(
  "a stdin line and an argument reach the program",
  await run("<?php echo trim(fgets(STDIN)), '|', implode('|', $argv), '|', $argc;", {
    stdin: "Ada\n",
    argv: ["two words", "-d"],
  }),
  { status: "ok", stdout: "Ada|main.php|two words|-d|3" },
);
expect(
  "php://stdin and fscanf read what is left; the text is UTF-8",
  await run(
    "<?php fscanf(STDIN, '%d %d', $a, $b); echo $a + $b, ' ', strrev(stream_get_contents(STDIN)), mb_strlen('é😀');",
    { stdin: "3 4\ncba" },
  ),
  { status: "ok", stdout: "7 abc2" },
);
expect(
  "with no input the program sees an empty stdin and no arguments",
  await run("<?php var_dump(fgets(STDIN), $argc);"),
  { status: "ok", stdout: "bool(false)\nint(1)\n" },
);
await run("<?php $left = 1; file_put_contents('left', '1'); echo fgets(STDIN);", {
  stdin: "a\nb\n",
  argv: ["left"],
});
expect(
  "the next run sees nothing of the last one",
  await run("<?php var_dump(isset($left), file_exists('left'), fgets(STDIN), $argc);"),
  { status: "ok", stdout: "bool(false)\nbool(false)\nbool(false)\nint(1)\n" },
);
// Playgrounds on one page share the worker: runs asked for together are each on their own.
const together = await Promise.all(
  ["a", "b", "c"].map((name) =>
    run(
      "<?php echo isset($seen) ? 'mixed ' : ''; $seen = 1; echo fgets(STDIN), $argc, $argv[1], file_exists('f') ? ' mixed' : ''; touch('f'); echo $missing;",
      { stdin: name, argv: [name] },
      name,
    ),
  ),
);
for (const [i, name] of ["a", "b", "c"].entries())
  expect(
    `of three runs at once, ${name} has its own input, files and messages`,
    together[i] as Ran,
    {
      status: "ok",
      stdout: `${name}2${name}`,
      places: ["1:1 2 Undefined variable $missing"],
    },
  );
expect(
  "a warning has its line and the program goes on",
  await run("<?php\n  echo $missing;\necho 'on';"),
  {
    status: "ok",
    stdout: "on",
    stderr: "Warning: Undefined variable $missing in /app/main.php on line 2\n",
    places: ["2:3 2 Undefined variable $missing"],
  },
);
expect(
  "a warning the program silences is not shown",
  await run("<?php echo @$missing; set_error_handler(fn() => true); echo $other, 'on';"),
  { status: "ok", stdout: "on", stderr: "", places: [] },
);
expect("a syntax error has its token", await run("<?php\n$x = = 1;\n"), {
  status: "error",
  stdout: "",
  places: ['2:6 1 syntax error, unexpected token "="'],
});
expect("exit's status is told", await run("<?php echo 'a'; exit(3);"), {
  status: "error",
  stdout: "a",
  stderr: "The program exited with status 3.\n",
});
expect(
  "exit() is no error",
  await run("<?php register_shutdown_function(function () { echo 'b'; }); echo 'a'; exit;"),
  {
    status: "ok",
    stdout: "ab",
    stderr: "",
  },
);
expect("a fiber says what is missing", await run("<?php\nnew Fiber(fn() => 1);"), {
  status: "error",
  places: ["2:1 1 Uncaught Error: Fibers are not available in PHP in the browser"],
});
expect(
  "a recursion without end is PHP's own error, and the next run works",
  await run("<?php function f($n) { return f($n + 1) + 1; } f(0);"),
  { status: "error", stdout: "" },
);
expect(
  "no shell and no socket",
  await run(
    "<?php echo gettype(@shell_exec('ls')); var_dump(@fsockopen('example.org', 80), @fsockopen('127.0.0.1', 80));",
  ),
  { status: "ok", stdout: "booleanbool(false)\nbool(false)\n" },
);
expect(
  "integers have 64 bits, and so have the sizes PHP counts with",
  await run(
    "<?php echo PHP_INT_MAX, ' ', 5000000000 * 2, ' ', number_format(15150, -2), ' ', substr('x', PHP_INT_MIN);",
  ),
  { status: "ok", stdout: "9223372036854775807 10000000000 15,200 x" },
);
expect(
  "dates are in UTC, whatever the reader's zone",
  await run("<?php echo date('Y-m-d H:i T', easter_date(2026));"),
  { status: "ok", stdout: "2026-04-05 00:00 UTC" },
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
