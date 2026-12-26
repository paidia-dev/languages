/**
 * Checks that the reader's input reaches a Ruby program: the `run` output takes `stdin` and
 * `argv`, and the program reads the first with `gets`, `ARGF` and `$stdin`, the second from
 * `ARGV`. Run by the `ruby-input` check, under Node.js in the world the sandbox frame gives a
 * worker:
 *
 *   node languages/ruby/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints on stdout, run with the reader's input. */
async function stdout(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = pkg.open(text, { uri: "playground:///check/input.rb" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { stream: string; text: string }).text)
    .join("");
  return { status: result.status, printed };
}

let failed = 0;
async function expect(
  name: string,
  run: () => Promise<{ status: string; printed: string }>,
  want: string,
) {
  const { status, printed } = await run();
  if (status === "ok" && printed === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}: ${status} ${JSON.stringify(printed)}, wanted ${JSON.stringify(want)}`,
    );
  }
}

await expect(
  "a stdin line and an argument reach the program",
  () =>
    stdout("p $stdin.gets, ARGV, $0, $stdin.tty?\n", {
      stdin: "Ada é\nrest",
      argv: ["two words", "-x", "日本"],
    }),
  '"Ada é\\n"\n["two words", "-x", "日本"]\n"main.rb"\nfalse\n',
);
await expect(
  "gets and ARGF read stdin when there are no arguments",
  () =>
    stdout("p gets, gets(chomp: true), ARGF.each_line.map(&:to_i).sum\n", {
      stdin: "a\nb\n3\n4\n",
    }),
  '"a\\n"\n"b"\n7\n',
);
await expect(
  "with no input the program sees an empty stdin and no arguments",
  () => stdout("p gets, $stdin.read, ARGV\n", {}),
  'nil\n""\n[]\n',
);
await expect(
  "the next run does not see the last run's input or files",
  async () => {
    await stdout(
      "File.write('left', gets); File.write('/usr/lib/ruby/4.1.0/abbrev.rb', 'p :left')\n",
      {
        stdin: "over\n",
      },
    );
    return stdout("require 'abbrev'; p gets, ARGV, Dir.children('/').sort\n", {});
  },
  'nil\n[]\n["main.rb", "playground", "tmp", "usr"]\n',
);

await pkg.close();

const asking = await startPackage(dir, {
  roles: ["outputs"],
  variant: 0,
  features: { input: ["Zoë", "", "3"] },
});
await expect(
  "a program without an input text asks the reader for each line, to the end of the input",
  async () => {
    const uri = asking.open(
      'print "Name? "\np gets\nFiber.new { p gets }.resume\np $stdin.read, gets\n',
      { uri: "playground:///check/asks.rb" },
    );
    const { status, items } = await asking.produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      { timeoutMs: 60_000 },
    );
    return { status, printed: items.map((i) => (i.data as { text: string }).text).join("") };
  },
  'Name? "Zoë\\n"\n"\\n"\n"3\\n"\nnil\n',
);
await asking.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
