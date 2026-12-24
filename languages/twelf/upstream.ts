/**
 * Runs Twelf's own programs through the package's `run` and through native Twelf of the same
 * commit, and compares what each prints, its errors and their places. Each program that fails has an
 * error with its reason. Run by the `twelf-upstream` check:
 *
 *   node languages/twelf/upstream.ts <package-dir> <twelf-server> <twelf-source>
 *
 * The programs are Twelf's examples, exercises and tests, each file alone, which finds errors in
 * most of them, and each list of files (`.cfg`) as one text, since the playground has one file.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import type { Item, Position } from "@paidia/protocol";

const [dir, server, source] = process.argv.slice(2);
if (!dir || !server || !source)
  throw new Error("usage: upstream.ts <package-dir> <twelf-server> <twelf-source>");

/** Lists left out: searches that native Twelf does not end in a minute, and texts of 1 MB. */
const LONG = /^(?:examples\/tabled|exercises\/opt-eval|TEST\/crary)\/.*\.cfg$/;

/** The files of a list, those of the lists in it too. */
async function listed(path: string): Promise<string[]> {
  const files: string[] = [];
  for (const line of (await readFile(path, "utf8")).split("\n")) {
    const name = line.replace(/%.*/, "").trim();
    if (name === "") continue;
    const file = join(dirname(path), name);
    files.push(...(name.endsWith(".cfg") && existsSync(file) ? await listed(file) : [file]));
  }
  return files;
}

/** What Twelf's own programs do not have: modules, and an error that does not say it is one. */
const NAT = "%sig NAT = {\n  nat : type.\n  z : nat.\n  s : nat -> nat.\n}.\n";
const MORE: [name: string, text: string][] = [
  [
    "a structure",
    `${NAT}%struct N : NAT.\none : N.nat = N.s N.z.\np : N.nat -> type.\nq : p nat.\n`,
  ],
  [
    "include and open",
    `${NAT}%sig LIST = {\n  %include NAT.\n  list : type.\n  nil : list.\n  cons : nat -> list -> list.\n}.\n%struct L : LIST.\n%open L.\nx = cons (s z) nil.\n%query 1 1 list.\n`,
  ],
  [
    "signatures in signatures",
    `%sig A = {\n  %sig B = {\n    b : type.\n  }.\n  %struct x : B.\n  c : x.b -> type.\n}.\n%struct a : A.\ne : a.x.b.\n`,
  ],
  ["an error in a signature", "%sig A = {\n  a : typ.\n}.\nb : type.\n"],
  ["a family without worlds", "a : type.\np : a -> type.\n%mode p +X.\n%total X (p X).\nb : a.\n"],
];

async function programs(): Promise<[name: string, text: string][]> {
  const found: [string, string][] = [...MORE];
  for (const part of ["TEST", "examples", "examples-clp", "exercises"])
    for (const name of (await readdir(join(source as string, part), { recursive: true })).sort()) {
      if (LONG.test(join(part, name))) continue;
      const path = join(source as string, part, name);
      const files = /\.(?:elf|thm)$/.test(name)
        ? [path]
        : name.endsWith(".cfg")
          ? await listed(path)
          : [];
      if (files.length === 0 || (name.endsWith(".cfg") && files.length === 1)) continue;
      if (!files.every((file) => existsSync(file))) continue;
      const texts = await Promise.all(files.map((file) => readFile(file, "utf8")));
      found.push([join(part, name), texts.join("\n")]);
    }
  return found;
}

/** What a check says: its text, and its errors with their places, where Twelf gives one. */
interface Said {
  status: string;
  printed: string;
  errors: { place?: string; message: string }[];
}

/** What native Twelf says of a text, which it reads from a file named as in the package. */
const here = await mkdtemp(join(tmpdir(), "twelf-"));
async function native(text: string): Promise<Said> {
  await writeFile(join(here, "string"), text);
  const { stdout, status } = spawnSync(server as string, [], {
    cwd: here,
    input: "loadFile string\nOS.exit\n",
    encoding: "utf8",
    maxBuffer: 2 ** 28,
  });
  if (status !== 0) throw new Error(`twelf-server ended with ${status}`);
  const said: Said = {
    status: stdout.endsWith("%% ABORT %%\n") ? "error" : "ok",
    printed: "",
    errors: [],
  };
  const parts = stdout
    .slice(stdout.indexOf("[Opening file string]\n") + "[Opening file string]\n".length)
    .replace("[Closing file string]\n", "")
    .replace(/%% (?:OK|ABORT) %%\n$/, "")
    .split(/^(?=string:)/m);
  for (const part of parts) {
    const [begin, place] = /^string:(?:(\S+) Error: \n)?/.exec(part) ?? [];
    const message = part.slice(begin?.length ?? 0).trim();
    if (begin === undefined) said.printed += part;
    else if (!/^\d+ errors? found$/.test(message))
      said.errors.push({
        ...(place === undefined ? {} : { place }),
        // The package's own words for these two.
        message: message
          .replace(/string:(\d+)\.(\d+)-\d+\.\d+/g, "line $1, column $2")
          .replace(
            /^(%\w+) not safe: .*/,
            "Twelf takes $1 only with its flag `unsafe`, which is off here.",
          ),
      });
  }
  // An error can come with nothing that says it is one: then it is the last line.
  if (said.status === "error" && said.errors.length === 0) {
    const at = said.printed.trimEnd().lastIndexOf("\n") + 1;
    return {
      ...said,
      printed: said.printed.slice(0, at),
      errors: [{ message: said.printed.slice(at).trim() }],
    };
  }
  return said;
}

/** A place as Twelf writes it: lines and columns from 1, columns in bytes. */
function written(text: string, { start, end }: { start: Position; end: Position }): string {
  const lines = text.split("\n");
  const at = ({ line, character }: Position) =>
    `${line + 1}.${Buffer.byteLength(lines[line]?.slice(0, character) ?? "") + 1}`;
  return `${at(start)}-${at(end)}`;
}

const same = (a: Said, b: Said) =>
  a.status === b.status &&
  (a.status === "error") === a.errors.length > 0 &&
  a.printed === b.printed &&
  a.errors.length === b.errors.length &&
  b.errors.every(
    ({ place, message }, i) =>
      message === a.errors[i]?.message &&
      (place === undefined ||
        place === a.errors[i]?.place ||
        // Where Twelf marks nothing, the page marks a character.
        (/^(.*)-\1$/.test(place) && a.errors[i]?.place?.startsWith(place.replace(/-.*/, "-")))),
  );

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
const all = await programs();
let failed = 0;
let wrong = 0;
for (const [name, text] of all) {
  const uri = pkg.open(text, { uri: "playground:///upstream/main.elf" });
  const { status, items } = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 600_000 },
  );
  const isDiagnostics = (i: Item) => i.kind === "application/vnd.playground.diagnostics+json";
  const got: Said = {
    status,
    printed: itemsToText(items.filter((i) => !isDiagnostics(i))).replace(
      /^No declarations\. .*\n/,
      "",
    ),
    errors: items
      .filter(isDiagnostics)
      .flatMap((i) => i.data as { message: string; range: { start: Position; end: Position } }[])
      .map(({ message, range }) => ({ place: written(text, range), message })),
  };
  const wanted = await native(text);
  if (status === "error") wrong++;
  if (same(got, wanted)) continue;
  failed++;
  const [a, b] = [JSON.stringify(got), JSON.stringify(wanted)];
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  const near = (s: string) => s.slice(Math.max(0, at - 60), at + 200);
  console.log(`FAIL ${name}\n  got    ${near(a)}\n  native ${near(b)}`);
}
await pkg.close();
console.log(
  `${all.length - failed} of ${all.length} as native Twelf says, ${wrong} of them errors`,
);
if (failed > 0 || all.length < 300) process.exit(1);
