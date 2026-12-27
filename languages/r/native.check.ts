/**
 * Compares the package's R with the native R of the same build, on the examples of the help pages of R's own
 * packages and on R's own tests (cases.R): each program runs in both, and what they print must be equal.
 * native.known names the programs that differ, by cause. Run by the `r-native` check, under Node.js:
 *
 *   node languages/r/native.check.ts <package-dir> <native R> <R's source>
 *     [--jobs <n>] [--out <dir>] [<package>[/<program>]…]
 *
 * With names it runs those only. `--out` keeps what each printed, to compare by eye.
 */
import { spawn, spawnSync } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { runner } from "./engine.ts";
import { loadRFrom } from "./engine-node.ts";

const PACKAGES =
  "base compiler datasets graphics grDevices grid methods parallel splines stats stats4 tools utils".split(
    " ",
  );

/** The time that a program has on either side. */
const LIMIT = 900_000;

/** What native R runs in, as engine.ts sets it for the page. */
const ENVIRONMENT = {
  LANG: "en_US.UTF-8",
  LC_ALL: "en_US.UTF-8",
  TZ: "UTC",
  R_DEFAULT_PACKAGES: undefined,
};

/**
 * native.known: a paragraph for each cause, which begins with it (`#`), then the programs. With "At times:" a
 * program may also print the same.
 */
function readKnown(): Map<string, string> {
  const known = new Map<string, string>();
  let why = "";
  for (const line of readFileSync(join(import.meta.dirname, "native.known"), "utf8").split("\n")) {
    if (line.startsWith("#")) why = line.slice(2);
    else if (line !== "") known.set(line, why);
  }
  return known;
}

/**
 * The moment, in the forms in which R writes it: a day with a time. The days beside today count too, since a
 * program prints the time an hour ago, and midnight may pass while the check runs.
 */
const NOW = (() => {
  const time = "\\d\\d:\\d\\d:\\d\\d(\\.\\d+)?( [AP]M)?";
  const days = [-1, 0, 1].map((beside) => {
    const day = new Date(Date.now() + beside * 86_400_000);
    const month = day.toUTCString().split(" ")[2];
    return `${day.toISOString().slice(0, 10)}[ T]${time}|\\w{3} ${month} ${day.getUTCDate()} ${time} ${day.getUTCFullYear()}`;
  });
  return new RegExp(days.join("|"), "g");
})();

/** What may differ between two runs of the same R: addresses, names of the moment, the time, and timings. */
const normal = (text: string) =>
  text
    .replace(/0x[0-9a-f]{6,16}|@[0-9a-f]{6,12}\b|(?<=<pointer: )0x[0-9a-f]+/g, "0x…")
    .replace(/\/tmp\/Rtmp\w+/g, "/tmp/Rtmp…")
    .replace(/\b(file|plot|runri|runro|test)[0-9a-f]{8,14}\b/g, "$1…")
    .replace(NOW, "now")
    .replace(
      /^(\[1\] "?)?(Time elapsed|Time {2}|total {2}).*$|(?<=user(?: +system +elapsed|\.self) *\n).*$/gm,
      "timing",
    )
    .replace(/[ \t]+$/gm, "");

/** The option of profile.R that shows in what a program prints. */
const PROFILE = 'options(keep.source = TRUE); Sys.unsetenv("R_PROFILE")\n';

function native(r: string, program: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "native-"));
  writeFileSync(join(dir, "main.R"), readFileSync(program));
  writeFileSync(join(dir, ".site"), PROFILE);
  return new Promise((resolve) => {
    // One pipe for both streams, so that they keep their order.
    const child = spawn("sh", ["-c", 'exec "$0" main.R 2>&1', join(r, "bin/Rscript")], {
      cwd: dir,
      env: {
        ...process.env,
        ...ENVIRONMENT,
        HOME: dir,
        PAGER: "cat",
        R_PROFILE: join(dir, ".site"),
      },
      stdio: ["ignore", "pipe", "ignore"],
      timeout: LIMIT,
    });
    const printed: Buffer[] = [];
    child.stdout.on("data", (bytes: Buffer) => printed.push(bytes));
    child.on("close", (status, signal) => {
      rmSync(dir, { recursive: true, force: true });
      const text = Buffer.concat(printed)
        .toString("utf8")
        .replaceAll(dir, "/app")
        .replaceAll(join(r, "lib/R"), "/usr/lib/R")
        .replaceAll(`${tmpdir()}/Rtmp`, "/tmp/Rtmp");
      resolve(`${text}<${signal ?? status}>\n`);
    });
  });
}

if (isMainThread) await main();
else await lane(workerData as string);

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { jobs: { type: "string" }, out: { type: "string" } },
  });
  const [dir, r, source, ...wanted] = positionals;
  if (!dir || !r || !source)
    throw new Error("usage: native.check.ts <package-dir> <native R> <R's source> [<program>…]");
  const known = readKnown();
  const cases = mkdtempSync(join(tmpdir(), "cases-"));
  const written = spawnSync(
    join(r, "bin/Rscript"),
    [join(import.meta.dirname, "cases.R"), source, cases, ...PACKAGES],
    { encoding: "utf8" },
  );
  if (written.status !== 0) throw new Error(written.stderr);
  const programs = globSync("*/*.R", { cwd: cases })
    .map((path) => path.replace(/\.R$/, ""))
    .filter(
      (name) => wanted.length === 0 || wanted.some((w) => name === w || name.startsWith(`${w}/`)),
    )
    .sort();
  if (programs.length === 0) throw new Error("no programs");

  let next = 0;
  let wrong = 0;
  let same = 0;
  const work = () =>
    new Promise<void>((resolve) => {
      const start = () => {
        const worker = new Worker(import.meta.filename, {
          workerData: dir,
          // The stack a worker has in Chromium.
          resourceLimits: { stackSizeMb: 0.5, maxOldGenerationSizeMb: 4096 },
        });
        let name: string | undefined;
        let expected: Promise<string> | undefined;
        let timer: NodeJS.Timeout | undefined;
        const end = async (got: string) => {
          clearTimeout(timer);
          if (name === undefined || expected === undefined) return;
          const [here, there] = [normal(got), normal(await expected)];
          const why = known.get(name);
          if ((here === there) === (why === undefined) || why?.startsWith("At times:")) {
            if (here === there) same++;
          } else {
            wrong++;
            console.log(
              `FAIL ${name}: ${here === there ? `is as in R, but native.known has it: ${why}` : first(here, there)}`,
            );
          }
          if (values.out) {
            const at = join(values.out, name);
            mkdirSync(dirname(at), { recursive: true });
            writeFileSync(`${at}.page`, here);
            writeFileSync(`${at}.native`, there);
          }
        };
        const give = () => {
          name = programs[next++];
          if (name === undefined) return void worker.terminate().then(() => resolve());
          expected = native(r, join(cases, `${name}.R`));
          timer = setTimeout(() => void end("<timeout>\n").then(renew), LIMIT);
          worker.postMessage(readFileSync(join(cases, `${name}.R`), "utf8"));
        };
        const renew = () => {
          void worker.terminate();
          start();
        };
        worker.on("message", (got: string | null) => {
          if (got === null) give();
          else void end(got).then(give);
        });
        worker.on("error", (error) => void end(`<${error}>\n`).then(renew));
      };
      start();
    });
  const jobs = Number(values.jobs ?? process.env["NIX_BUILD_CORES"]) || availableParallelism();
  await Promise.all(Array.from({ length: jobs }, work));
  rmSync(cases, { recursive: true, force: true });
  console.log(
    `${programs.length} programs: ${same} print what native R prints, ${programs.length - same - wrong} differ as native.known says, ${wrong} not as expected`,
  );
  if (wrong > 0) process.exit(1);
}

/** The first line that differs. */
function first(here: string, there: string): string {
  const [a, b] = [here.split("\n"), there.split("\n")];
  const at = a.findIndex((line, i) => line !== b[i]);
  const line = at < 0 ? a.length : at;
  return `line ${line + 1}\n  page:   ${a[line] ?? "(nothing)"}\n  native: ${b[line] ?? "(nothing)"}`;
}

/** One worker's loop: a program comes, what it prints goes. */
async function lane(dir: string) {
  const { make, need } = await loadRFrom(dir);
  await need("graphics");
  const run = await runner(make);
  const port = parentPort as NonNullable<typeof parentPort>;
  port.on("message", async (code: string) => {
    let printed = "";
    try {
      const { status } = await run(code, {
        first: 1,
        last: code.split("\n").length,
        write: (_stream, text) => {
          printed += text;
        },
        plot() {},
      });
      port.postMessage(`${printed}<${status}>\n`);
    } catch (error) {
      port.postMessage(`${printed}<${error}>\n`);
    }
  });
  port.postMessage(null);
}
