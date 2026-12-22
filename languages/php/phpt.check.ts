/**
 * Runs PHP's own tests (`*.phpt`, from the release's source) of the language and of what this
 * build has on the interpreter the package ships, and compares what fails, and what asks to be
 * skipped, with phpt.known, which names those tests and why. Run by the `php-tests` check, under
 * Node.js:
 *
 *   node languages/php/phpt.check.ts <dir with php.js and php.wasm> <php source>
 *     [--jobs <n>] [--out <results.json>] [<directory or test of the source>…]
 *
 * With directories it runs those in place of `AREAS`. All of them take about five minutes of one
 * core. The rules are those of PHP's own runner (run-tests.php), as far as these tests use them.
 * A test that needs an extension this build has not, or a web server's request, or that PHP marks
 * as failing now and then, is skipped with no entry in phpt.known. For a new release, `--out` keeps every result to compare.
 */
import { existsSync, globSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { loadPhpFrom } from "./engine-node.ts";

/**
 * Not here, of the standard library's: `file`, `streams`, `poll`, `network`, `dns`, `http` and `mail`,
 * which are about a system's disk, sockets and processes.
 */
const AREAS = [
  "Zend/tests",
  ..."basic classes func lang output security strings".split(" ").map((name) => `tests/${name}`),
  ..."bcmath calendar ctype date dom filter hash iconv json lexbor mbstring pcre pdo_sqlite random reflection session simplexml spl sqlite3 tokenizer uri xml xmlreader xmlwriter"
    .split(" ")
    .map((name) => `ext/${name}/tests`),
  "ext/standard/tests/*.phpt",
  ..."array assert class_object crypt dir directory filters general_functions hrtime image ini_info math misc password random serialize strings time url versioning"
    .split(" ")
    .map((name) => `ext/standard/tests/${name}`),
];

/** The settings PHP's own runner gives every test. */
const SETTINGS = [
  "output_handler=",
  "open_basedir=",
  "disable_functions=",
  "output_buffering=Off",
  "error_reporting=30719",
  "fatal_error_backtraces=Off",
  "display_errors=1",
  "display_startup_errors=1",
  "log_errors=0",
  "html_errors=0",
  "report_memleaks=1",
  "docref_root=",
  "docref_ext=.html",
  "error_prepend_string=",
  "error_append_string=",
  "auto_prepend_file=",
  "auto_append_file=",
  "ignore_repeated_errors=0",
  "precision=14",
  "serialize_precision=-1",
  "memory_limit=128M",
  "zend.assertions=1",
  "zend.exception_ignore_args=0",
  "zend.exception_string_param_max_len=15",
  "short_open_tag=0",
];

interface Result {
  is: "pass" | "skip" | "fail" | "timeout";
  /** What a failing test printed; of a skipped one, what it said when it asked to be skipped. */
  got?: string;
}

/** What phpt.known tells of a test. */
interface Known {
  is: "fail" | "skip" | "endless";
  /** What it prints when it fails for the reason given. */
  says?: string;
}

/**
 * phpt.known: a paragraph for each cause, which begins with it (`#`). Then a line `says <text>`, if
 * every test of the paragraph prints that text when it fails, and the tests: `skip <path>` for one
 * that asks to be skipped, `endless <path>` for one that would wait for the time limit and is not
 * run, and the path alone for one that fails.
 */
function readKnown(): Map<string, Known> {
  const known = new Map<string, Known>();
  let says: string | undefined;
  for (const line of readFileSync(join(import.meta.dirname, "phpt.known"), "utf8").split("\n")) {
    if (line === "") says = undefined;
    else if (line.startsWith("says ")) says = line.slice(5);
    else if (!line.startsWith("#")) {
      const [test = "", word] = line.split(" ").reverse();
      const is = word === "skip" || word === "endless" ? word : "fail";
      known.set(test, { is, ...(says === undefined ? {} : { says }) });
    }
  }
  return known;
}

if (isMainThread) await main();
else await lane(workerData as { php: string; source: string });

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { jobs: { type: "string" }, out: { type: "string" } },
  });
  const [php, source, ...areas] = positionals;
  if (!php || !source) throw new Error("usage: phpt.check.ts <php-dir> <php-source> [<area>…]");
  const known = readKnown();
  const tests = (areas.length > 0 ? areas : AREAS)
    .flatMap((area) =>
      globSync(area.endsWith(".phpt") ? area : `${area}/**/*.phpt`, { cwd: source }),
    )
    .filter((test) => known.get(test)?.is !== "endless")
    .sort();
  if (tests.length === 0) throw new Error(`no tests in ${source}`);

  const results: Record<string, Result> = {};
  let next = 0;
  /** A worker that takes one test after the other; after a test without end, a new one. */
  const work = () =>
    new Promise<void>((resolve) => {
      const start = () => {
        const worker = new Worker(import.meta.filename, {
          workerData: { php, source },
          // The stack a worker has in Chromium.
          resourceLimits: { stackSizeMb: 0.5 },
        });
        let test: string | undefined;
        let timer: NodeJS.Timeout | undefined;
        const give = () => {
          test = tests[next++];
          if (test === undefined) return void worker.terminate().then(() => resolve());
          timer = setTimeout(() => end({ is: "timeout" }), 20_000);
          worker.postMessage(test);
        };
        const end = (result: Result) => {
          clearTimeout(timer);
          if (test !== undefined) results[test] = result;
          void worker.terminate();
          start();
        };
        worker.on("message", (result: Result | "ready") => {
          clearTimeout(timer);
          if (result !== "ready" && test !== undefined) results[test] = result;
          give();
        });
        worker.on("error", (error) => end({ is: "fail", got: String(error) }));
      };
      start();
    });
  const jobs = Number(values.jobs ?? process.env["NIX_BUILD_CORES"]) || availableParallelism();
  await Promise.all(Array.from({ length: jobs }, work));
  if (values.out) writeFileSync(values.out, JSON.stringify(results));

  const count = { pass: 0, skip: 0, fail: 0, timeout: 0 };
  let wrong = 0;
  for (const test of tests) {
    const { is, got } = results[test] as Result;
    count[is]++;
    const { is: expected = "pass", says } = known.get(test) ?? {};
    // A test that is skipped for what it is, not for what it finds, says nothing.
    const now = is === "timeout" ? "fail" : is === "skip" && got === undefined ? "pass" : is;
    if (now === expected && (says === undefined || got?.includes(says))) continue;
    wrong++;
    const because = says === undefined ? "" : ` with: ${says}`;
    console.log(
      `FAIL ${test}: ${is}, expected ${expected}${because}\n${(got ?? "").slice(0, 600)}\n`,
    );
  }
  console.log(`${tests.length} of PHP's tests: ${JSON.stringify(count)}, ${wrong} not as expected`);
  if (wrong > 0) process.exit(1);
}

/** One worker's loop: a test's path comes, its result goes. */
async function lane({ php, source }: { php: string; source: string }) {
  const create = await loadPhpFrom(php);
  const port = parentPort as NonNullable<typeof parentPort>;

  /** What a test may include: files beside it, in the test directories above it, and shared ones. */
  let near: { of: string; files: [path: string, data: Uint8Array][] } = { of: "", files: [] };
  const neighbours = (dir: string) => {
    if (near.of === dir) return near.files;
    const files: [string, Uint8Array][] = [];
    const take = (from: string, deep: boolean) => {
      for (const name of readdirSync(join(source, from))) {
        const path = join(from, name);
        const stat = statSync(join(source, path));
        if (stat.isDirectory()) {
          if (deep && name !== "tests") take(path, true);
        } else if ((!name.endsWith(".phpt") || name === "common.phpt") && stat.size < 3e6)
          files.push([path, readFileSync(join(source, path))]);
      }
    };
    take(dir, true);
    for (let up = dirname(dir); /(^|\/)tests(\/|$)/.test(up); up = dirname(up)) take(up, false);
    for (const shared of ["ext/pdo/tests", "ext/standard/tests/file", "tests"]) take(shared, false);
    near = { of: dir, files };
    return files;
  };

  const run = async (
    path: string,
    code: string,
    options: { settings?: string[]; argv?: string[]; stdin?: string; env?: Record<string, string> },
  ): Promise<string> => {
    const instance = await create({ TZ: "UTC", ...options.env });
    const { files } = instance;
    const at = (name: string) => `/php/${name}`;
    files.mkdirTree(at(dirname(path)));
    for (const [name, data] of neighbours(dirname(path))) {
      files.mkdirTree(at(dirname(name)));
      files.writeFile(at(name), data);
    }
    files.writeFile(at(path), Buffer.from(code, "latin1"));
    // Some tests open themselves.
    const self = path.replace(/\.php$/, ".phpt");
    if (existsSync(join(source, self))) files.writeFile(at(self), readFileSync(join(source, self)));
    files.chdir("/php");
    const written: Buffer[] = [];
    try {
      const status = instance.execute(at(path), {
        settings: [...SETTINGS, ...(options.settings ?? [])],
        argv: options.argv ?? [],
        stdin: Buffer.from(options.stdin ?? "", "latin1"),
        write: (_stream, bytes) => void written.push(Buffer.from(bytes)),
      });
      // As PHP's own runner tells it: 137 is PHP's status at twice its memory limit.
      if (status > 128 && status < 160) written.push(Buffer.from(`\nTermsig=${status - 128}\n`));
    } catch (error) {
      written.push(Buffer.from(`\n${error}`));
    }
    return Buffer.concat(written).toString("latin1");
  };

  const list = "<?php echo strtolower(implode(' ', get_loaded_extensions()));";
  // "zend opcache" is `opcache` in the tests.
  const extensions = new Set((await run("extensions.php", list, {})).split(" "));
  port.on("message", async (test: string) => {
    let result: Result;
    try {
      result = await judge(test, readFileSync(join(source, test), "latin1"), extensions, run);
    } catch (error) {
      result = { is: "fail", got: String((error as Error).stack) };
    }
    port.postMessage(result);
  });
  port.postMessage("ready");
}

/** Sections of a test that need a web server's request, a debugger, a terminal or another test. */
const ELSEWHERE = [
  "CAPTURE_STDIO",
  "POST",
  "POST_RAW",
  "PUT",
  "GET",
  "COOKIE",
  "CGI",
  "PHPDBG",
  "REDIRECTTEST",
  "FILE_EXTERNAL",
];

type Run = (
  path: string,
  code: string,
  options: { settings?: string[]; argv?: string[]; stdin?: string; env?: Record<string, string> },
) => Promise<string>;

async function judge(
  test: string,
  text: string,
  extensions: Set<string>,
  run: Run,
): Promise<Result> {
  const parts = new Map<string, string>();
  let part = "";
  for (const line of text.split(/(?<=\n)/)) {
    const title = /^--([_A-Z]+)--\r?\n?$/.exec(line)?.[1];
    part = title ?? part;
    parts.set(part, title === undefined ? (parts.get(part) ?? "") + line : "");
  }
  const lines = (name: string) =>
    (parts.get(name) ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
  const tidy = (output: string) => output.replaceAll("\r\n", "\n").trim();

  const code = parts.get("FILE") ?? parts.get("FILEEOF");
  // Of a test marked XFAIL or FLAKY PHP itself does not say how it ends.
  const open = parts.has("XFAIL") || parts.has("FLAKY");
  if (code === undefined || open || ELSEWHERE.some((name) => parts.has(name)))
    return { is: "skip" };
  if (lines("EXTENSIONS").some((name) => !extensions.has(name.toLowerCase())))
    return { is: "skip" };

  const path = test.replace(/\.phpt$/, ".php");
  const settings = lines("INI")
    .filter((line) => !line.startsWith(";") && line.includes("="))
    .map((line) => line.replace(/\s*=\s*/, "=").replaceAll("{PWD}", `/php/${dirname(test)}`));
  const env = Object.fromEntries(
    lines("ENV").flatMap((line) => {
      const [name = "", ...value] = line.split("=");
      // PHP's own runner starts PHP with proc_open(), which leaves empty variables out.
      return value.join("=") === "" ? [] : [[name, value.join("=")]];
    }),
  );
  const skip = parts.get("SKIPIF");
  if (skip !== undefined) {
    const said = await run(join(dirname(path), `${basename(path, ".php")}.skip.php`), skip, {
      settings,
      env,
    });
    if (/^\s*(skip|xfail|flaky)/i.test(said)) return { is: "skip", got: said.trim() };
  }
  const argv = (parts.get("ARGS") ?? "")
    .trim()
    .split(/\s+/)
    .filter((argument) => argument !== "")
    .map((argument) => argument.replace(/^(['"])(.*)\1$/, "$2"));
  const got = tidy(
    await run(path, parts.has("FILEEOF") ? code.replace(/\r?\n$/, "") : code, {
      settings,
      argv,
      env,
      stdin: parts.get("STDIN") ?? "",
    }),
  );

  const exact = parts.get("EXPECT");
  const format = parts.get("EXPECTF");
  const passes =
    exact !== undefined
      ? tidy(exact) === got
      : format !== undefined
        ? pattern(tidy(format)).test(got)
        : new RegExp(`^${tidy(parts.get("EXPECTREGEX") ?? "")}$`, "s").test(got);
  return passes ? { is: "pass" } : { is: "fail", got };
}

const PLACEHOLDERS: Record<string, string> = {
  e: "\\/",
  s: "[^\\r\\n]+",
  S: "[^\\r\\n]*",
  a: "[\\s\\S]+",
  A: "[\\s\\S]*",
  w: "\\s*",
  i: "[+-]?\\d+",
  d: "\\d+",
  x: "[0-9a-fA-F]+",
  f: "[+-]?(?:\\d+|(?=\\.\\d))(?:\\.\\d+)?(?:[Ee][+-]?\\d+)?",
  c: "[\\s\\S]",
  "0": "\\x00",
};

/** An `EXPECTF` text as a regular expression: `%d` and the like, and `%r…%r` around a pattern. */
function pattern(format: string): RegExp {
  let source = "";
  for (const [piece, own, letter] of format.matchAll(/%r([\s\S]*?)%r|%([esSaAwidxfc0])|[\s\S]/g)) {
    if (own !== undefined) source += `(${own})`;
    else source += PLACEHOLDERS[letter ?? ""] ?? piece.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  return new RegExp(`^${source}$`, "s");
}
