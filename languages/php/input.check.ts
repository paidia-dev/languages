/**
 * Checks that the reader's input reaches a PHP program (the `run` output takes
 * `stdin` and `argv`), and what a program sees of the command line around it:
 * its messages with their lines, also when the page has hidden code, its exit
 * status, what this build has not. Run by the `php-input` check, under Node.js in
 * the world the sandbox frame gives a worker, in a time zone that is not UTC:
 *
 *   node languages/php/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";
import { composeDocument } from "@paidia/core/data";
import { lateLines } from "../late-lines.check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { variant: 0 });

interface Ran {
  status: string;
  stdout: string;
  stderr: string;
  /** The web page drawn from what the program printed, if any. */
  page?: string | undefined;
  /** Each diagnostic as `<line>:<column> <severity> <message>`, from 1. */
  places: string[];
}

type Mark = {
  range: { start: { line: number; character: number } };
  severity?: number;
  message: string;
};
const place = ({ range: { start }, severity, message }: Mark) =>
  `${start.line + 1}:${start.character + 1} ${severity} ${message}`;

/** Runs `code` with the reader's input and the page's hidden `setup`, as the document `name`. */
async function run(
  code: string,
  { setup = "", ...input }: { stdin?: string; argv?: string[]; setup?: string } = {},
  name = "input",
): Promise<Ran> {
  const { text, firstLine } = composeDocument({ setup, prelude: "", code }, pkg.manifest);
  const uri = pkg.open(text, { uri: `playground:///check/${name}.php` });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri, text, firstLine }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const ran: Ran = { status: result.status, stdout: "", stderr: "", places: [] };
  for (const { kind, data } of result.items) {
    if (kind === "text/x-ansi") {
      const { stream, text } = data as { stream: "stdout" | "stderr"; text: string };
      ran[stream] += text;
    } else if (kind === "text/html") ran.page = String(data);
    else if (kind === "application/vnd.playground.diagnostics+json")
      ran.places.push(...(data as Mark[]).map(place));
  }
  return ran;
}

/** What the language server marks in `code` after the page's hidden `setup`. */
async function marks(code: string, setup = ""): Promise<Pick<Ran, "places">> {
  const { text } = composeDocument({ setup, prelude: "", code }, pkg.manifest);
  const uri = pkg.open(text, { uri: "playground:///check/marks.php" });
  const found = await pkg.diagnostics(uri, { timeoutMs: 60_000 });
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return { places: found.map(place) };
}

let failed = 0;
function expect<T extends Partial<Ran>>(name: string, got: T, want: Partial<T>) {
  const wrong = (Object.keys(want) as (keyof T)[]).filter(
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

// Hidden code: two lines and the line `?>`, so the reader's line 1 is the document's line 4.
const setup =
  "<?php\nfunction hidden($x) { if ($x < 0) throw new RangeException('neg'); return $x; } $shared = 'shared';";
expect("a warning names the reader's line", await run("<?php\necho $missing;\n", { setup }), {
  status: "ok",
  stderr: "Warning: Undefined variable $missing in /app/main.php on line 2\n",
  places: ["5:1 2 Undefined variable $missing"],
});
expect(
  "a trace names the reader's lines, and the hidden ones as another file's",
  await run("<?php\nfunction mine() { return hidden(-1); }\nmine();\n", { setup }),
  {
    status: "error",
    stderr:
      "Fatal error: Uncaught RangeException: neg in /app/setup.php:2\nStack trace:\n#0 /app/main.php(2): hidden(-1)\n#1 /app/main.php(3): mine()\n#2 {main}\n  thrown in /app/setup.php on line 2\n",
    places: ["2:1 1 Uncaught RangeException: neg"],
  },
);
expect(
  "a syntax error after hidden code has its token",
  await run("<?php\n$x = = 1;\n", { setup }),
  { status: "error", places: ['5:6 1 syntax error, unexpected token "="'] },
);
expect(
  "an unclosed brace names the reader's line",
  await run("<?php\nfunction f() {\n  echo 1;\n", { setup }),
  { status: "error", places: ["6:3 1 Unclosed '{' on line 2"] },
);
expect(
  "__LINE__ counts the reader's lines; hidden names are there; the reader's file has its own start",
  await run(
    "<?php\ndeclare(strict_types=1);\nnamespace App;\necho __LINE__, (new \\Exception)->getLine(), $shared, \\hidden(2), __NAMESPACE__;\n",
    { setup },
  ),
  { status: "ok", stdout: "44shared2App", stderr: "", places: [] },
);
expect(
  "the server marks nothing of that, and marks what is wrong at the document's lines",
  await marks("<?php\ndeclare(strict_types=1);\nnamespace App;\n$x = = 1;\n", setup),
  { places: ['7:6 1 syntax error, unexpected token "="'] },
);
expect(
  "a message of the server's names no line",
  await marks("<?php\nfunction f() {\n  echo 1;\n", setup),
  { places: ["6:3 1 Unclosed '{'"] },
);
// Texts whose shape may or may not be hidden code before the reader's own.
const hides = "<?php\nfunction hidden($x) { return $x; }\n?>\n";
const shapes: [name: string, text: string, places: string[]][] = [
  [
    "a loop left open around `?>` and `<?php`",
    "<?php\nforeach ([1] as $x) {\n?>\n<?php\n  echo $x;\n}\n",
    [],
  ],
  ["`if:` around them", "<?php\nif (true):\n?>\n<?php\necho 1;\nendif;\n", []],
  ["a nowdoc that holds them", "<?php\n$s = <<<'E'\n?>\n<?php\necho 2;\nE;\n", []],
  ["strict types after hidden code", `${hides}<?php\ndeclare(strict_types=1);\necho 1;\n`, []],
  ["a namespace after hidden code", `${hides}<?php\nnamespace A;\necho 1;\n`, []],
  [
    "a syntax error after both",
    `${hides}<?php\nnamespace A;\n$x = = 1;\n`,
    ['6:6 1 syntax error, unexpected token "="'],
  ],
  [
    "a function declared twice after both",
    `${hides}<?php\ndeclare(strict_types=1);\nfunction f() {}\nfunction f() {}\n`,
    ["7:1 1 Cannot redeclare function f()"],
  ],
  [
    "strict types after hidden code, with a block around `?>` and `<?php`",
    `${hides}<?php\ndeclare(strict_types=1);\nif (1) {\n?>\n<?php\n}\n`,
    [],
  ],
  ["a class named as a hidden `use`", "<?php\nuse X\\Y;\n?>\n<?php\nclass Y {}\n", []],
  ["a hidden function declared again", `${hides}<?php\nfunction hidden() {}\n`, []],
  [
    "a namespace that comes late",
    "<?php\necho 1;\nnamespace A;\n",
    [
      "3:1 1 Namespace declaration statement has to be the very first statement or after any declare call in the script",
    ],
  ],
  ["a call of hidden code", `${hides}<?php\necho hidden(1);\n`, []],
  [
    "strict types after a line `#!…` after hidden code",
    `${hides}#!/usr/bin/env php\n<?php\ndeclare(strict_types=1);\n`,
    [],
  ],
  ["a namespace after `<?PHP` after hidden code", `${hides}<?PHP\nnamespace A;\n`, []],
];
for (const [name, text, places] of shapes)
  expect(`the server's marks: ${name}`, await marks(text), { places });
expect("exit's status is told", await run("<?php echo 'a'; exit(3);"), {
  status: "error",
  stdout: "a",
  stderr: "The program ended with exit status 3.\n",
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
  "a recursion without end is PHP's own error",
  await run("<?php function f($n) { return f($n + 1) + 1; } f(0);").then((ran) => ({
    ...ran,
    places: ran.places.map((p) => p.replace(/ \(tried to .*/, "")),
  })),
  {
    status: "error",
    stdout: "",
    places: ["1:1 1 Allowed memory size of 134217728 bytes exhausted"],
  },
);
expect(
  "one through PHP's C code says what happened, and the next run works",
  await run("<?php function f() { array_map('f', [1]); } echo 'a'; f();"),
  {
    status: "error",
    stdout: "a",
    stderr:
      "PHP stopped: objects, arrays or callbacks are nested too deep for the browser's stack.\n",
  },
);
expect("a status is one byte", await run("<?php exit(-1);"), {
  stderr: "The program ended with exit status 255.\n",
});
expect("256 is 0", await run("<?php exit(256);"), { status: "ok", stderr: "" });
expect(
  "an error is marked after any number of warnings",
  await run("<?php for ($i = 0; $i < 300; $i++) echo $u;\nthrow new Exception('last');").then(
    (ran) => ({ ...ran, places: ran.places.slice(200) }),
  ),
  { status: "error", places: ["2:1 1 Uncaught Exception: last"] },
);
expect(
  "a function this build cannot answer for says so",
  await run("<?php var_dump(set_time_limit(1)); echo memory_get_peak_usage();"),
  {
    status: "error",
    stdout: "bool(false)\n",
    places: [
      "1:1 1 Uncaught Error: memory_get_peak_usage() is not available in PHP in the browser",
    ],
  },
);
// Each answers from an invented value in Emscripten, or not at all.
for (const [call, want, why] of [
  ["getrusage()", false, "A page cannot measure the processor's time"],
  ["sys_getloadavg()", false, "A page cannot see how busy the machine is"],
  ["disk_free_space('/')", false, "There is no disk in the browser"],
  ["disk_total_space('/')", false, "There is no disk in the browser"],
  ["getservbyname('http', 'tcp')", false, "There is no list of services in the browser"],
  ["getservbyport(80, 'tcp')", false, "There is no list of services in the browser"],
  ["gethostbyname('example.org')", "example.org", "There is no network in the browser"],
  ["gethostbyaddr('192.0.2.1')", "192.0.2.1", "There is no network in the browser"],
  ["proc_nice(1)", false, "A page cannot change its priority"],
  ["gethostbynamel('example.org')", false, "There is no network in the browser"],
  ["file_get_contents('http://example.org')", false, "There is no network in the browser"],
  ["file_get_contents('https://example.org')", false, "There is no network in the browser"],
  ["syslog(LOG_INFO, 'x')", true, "There is no system log in the browser"],
  ["chown(__FILE__, 5)", false, "Operation not permitted"],
] as const) {
  const { stdout, places } = await run(`<?php echo json_encode(${call});`);
  expect(
    `${call} warns that it cannot tell`,
    { stdout, places: places.filter((p) => p.includes(`(): ${why}`)).map(() => "warned") },
    { stdout: JSON.stringify(want), places: ["warned"] },
  );
}
expect(
  "the time limit cannot be set by its setting either",
  await run("<?php echo json_encode(ini_set('max_execution_time', 5));"),
  { stdout: "false" },
);
expect(
  "the run's streams have their names in /dev too, and there is no terminal",
  await run(
    "<?php file_put_contents('/dev/stdout', 'a'); fwrite(fopen('/dev/stdout', 'a'), 'b'); file_put_contents('/dev/stderr', 'c'); echo json_encode([file('/dev/stdin'), fgets(STDIN), @fopen('/dev/tty', 'w'), @fopen('/dev/console', 'r')]);",
    { stdin: "one\ntwo" },
  ),
  { status: "ok", stdout: 'ab[["one\\n","two"],"one\\n",false,false]', stderr: "c" },
);
expect(
  "a lock is one handle's until it closes, and a wait for it that would never end is told",
  await run(
    "<?php [$a, $b] = [fopen('/tmp/x', 'w'), fopen('/tmp/x', 'w')]; echo json_encode([flock($a, LOCK_EX), flock($b, LOCK_SH | LOCK_NB, $taken), $taken, flock($b, LOCK_EX), fclose($a), flock($b, LOCK_EX | LOCK_NB)]);",
  ),
  {
    status: "ok",
    stdout: "[true,false,1,false,true,true]",
    places: [
      "1:1 2 flock(): The program itself holds this lock through another handle: to wait for it would never end",
    ],
  },
);
expect(
  "setlocale() knows the C library's one locale and no other",
  await run(
    "<?php $old = setlocale(LC_ALL, 0); echo json_encode([setlocale(LC_ALL, 'de_DE.UTF-8', 'nonsense'), setlocale(LC_ALL, 0) === $old, setlocale(LC_ALL, ['xx', 'C']), setlocale(LC_ALL, $old) === $old, setlocale(LC_CTYPE, 'C.UTF-8'), setlocale(LC_CTYPE, ''), putenv('LANG=de_DE'), setlocale(LC_ALL, '')]);",
  ),
  { stdout: '[false,true,"C",true,"C.UTF-8","C.UTF-8",true,false]' },
);
expect(
  "nothing of the reader's machine or the build's shows",
  await run(
    "<?php echo PHP_OS, ' ', php_uname('s'), ' ', getenv('LANG'), ' ', count(preg_grep('/ALLOC/', array_keys(getenv())));",
  ),
  { status: "ok", stdout: "Emscripten Emscripten C.UTF-8 0" },
);
expect(
  "sessions and iconv work",
  await run(
    "<?php session_start(); $_SESSION['n'] = 1; session_write_close(); session_start(); echo $_SESSION['n'], bin2hex(iconv('UTF-8', 'ISO-8859-1', 'é')), iconv_strlen('né');",
  ),
  { status: "ok", stdout: "1e92", stderr: "" },
);
expect(
  "iconv says when a character set has not a character",
  await run(
    "<?php var_dump(iconv('UTF-8', 'ISO-8859-1', '10 €')); echo bin2hex(iconv('UTF-8', 'BIG5', '日')), '|', iconv('SHIFT_JIS', 'UTF-8', \"\\x93\\xfa\");",
  ),
  {
    status: "ok",
    stdout: "bool(false)\na4e9|日",
    places: ["1:1 3 iconv(): Detected an illegal character in input string"],
  },
);
expect(
  "and writes it otherwise or leaves it out if asked, as GNU libiconv does",
  await run(
    "<?php foreach (['ISO-8859-1//TRANSLIT', 'ASCII//TRANSLIT', 'ASCII//IGNORE'] as $to) echo iconv('UTF-8', $to, '10 € café'), '|';",
  ),
  { status: "ok", stdout: "10 EUR caf\u{fffd}|10 EUR caf'e|10  caf|", places: [] },
);
expect(
  "a document's own character set is written with references for what it has not",
  await run(
    "<?php $d = new DOMDocument; $d->loadXML(\"<?xml version='1.0' encoding='SHIFT_JIS'?><a>\\x93\\xfa</a>\"); echo $d->documentElement->textContent; $d->encoding = 'ISO-8859-1'; echo substr_count($d->saveXML(), '&#');",
  ),
  { status: "ok", stdout: "日1" },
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
  await run(
    "<?php echo date('Y-m-d H:i T', easter_date(2026)), ' ', (new PDO('sqlite::memory:'))->query(\"SELECT datetime(0, 'unixepoch', 'localtime')\")->fetchColumn();",
  ),
  { status: "ok", stdout: "2026-04-05 00:00 UTC 1970-01-01 00:00:00" },
);
expect(
  "a page that a program prints is drawn too, up to where an error ended it",
  await run("<!doctype html>\n<h1><?= 6 * 7 ?></h1>\n<?php nope(); ?>\n</html>"),
  {
    status: "error",
    stdout: "<!doctype html>\n<h1>42</h1>\n",
    page: "<!doctype html>\n<h1>42</h1>\n",
  },
);
expect("other tags are text alone", await run("<p><?= 6 * 7 ?></p>"), {
  stdout: "<p>42</p>",
  page: undefined,
});

expect(
  "one that printed much and then computes shows each line as it prints it",
  {
    stdout: await lateLines(
      pkg,
      [
        "<?php",
        'for ($i = 0; $i < 600; $i++) echo "$i\\n";',
        "$start = microtime(true);",
        "while (microtime(true) - $start < 0.5);",
        'echo "step\\n";',
        'echo "loss\\n";',
        "while (true);",
      ].join("\n"),
      600,
    ),
  },
  { stdout: "step loss" },
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
