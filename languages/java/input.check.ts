/**
 * Checks that the reader's input reaches a Java program: the `run` output takes `stdin` and
 * `argv`, and the program reads the first with `IO.readln` or `System.in`, the second from
 * `main`'s argument. Run by the `java-input` check, under Node.js in the world the sandbox
 * frame gives a worker:
 *
 *   node languages/java/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints on stdout, run with the reader's input. */
async function stdout(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = pkg.open(text, { uri: "playground:///check/Main.java" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 120_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");
  return `${result.status}: ${printed}`;
}

let failed = 0;
async function expect(name: string, run: () => Promise<string>, want: string) {
  const got = await run();
  if (got === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
}

const READLN = [
  "void main(String[] args) {",
  '    var name = IO.readln("Name? ");',
  '    IO.println(name + " " + String.join("|", args) + " " + IO.readln());',
  "}",
  "",
].join("\n");

await expect(
  "a stdin line and an argument reach the program",
  () => stdout(READLN, { stdin: "Ada Ünïcode 🦆\n", argv: ["two words", "x"] }),
  "ok: Name? Ada Ünïcode 🦆 two words|x null\n",
);
await expect(
  "System.in gives every line, and then its end",
  () =>
    stdout(
      [
        "void main() throws IOException {",
        "    var in = new BufferedReader(new InputStreamReader(System.in));",
        '    in.lines().map(String::trim).forEach(line -> IO.println("<" + line + ">"));',
        "    IO.println(System.in.read());",
        "}",
        "",
      ].join("\n"),
      { stdin: "a\r\nb" },
    ),
  "ok: <a>\n<b>\n-1\n",
);
await expect(
  "with no input the program sees an empty stdin and no arguments",
  () => stdout(READLN, {}),
  "ok: Name? null  null\n",
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
