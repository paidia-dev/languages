/**
 * Checks that the reader's input reaches a Java program: the `run` output takes `stdin` and
 * `argv`, and the program reads the first with `IO.readln`, `System.in` or `Scanner`, the second
 * from `main`'s argument; without `stdin` it asks for each line as it needs it. What `Scanner`
 * gives is what OpenJDK 25's does for the same text. Two programs that run at once, as those of
 * two playgrounds of a page do in one worker, each keep their own, and a stopped one ends alone.
 * Run by the `java-input` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/java/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints on stdout, run with the reader's input. */
async function stdout(text: string, input: { stdin?: string; argv?: string[] }, on = pkg) {
  const uri = on.open(text, { uri: "playground:///check/Main.java" });
  const result = await on.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 120_000 },
  );
  on.notify("textDocument/didClose", { textDocument: { uri } });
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

/** A line of what each call gave, or the exception it threw. */
const SCANNER = [
  "void main() {",
  "    var in = new Scanner(System.in);",
  '    IO.println(in.nextInt() + " " + in.hasNextInt() + " " + in.nextDouble() + "|" + in.nextLine() + "|");',
  "    IO.println(in.nextLine());",
  "    try { in.nextInt(); } catch (InputMismatchException e) { IO.println(e); }",
  '    IO.println(in.next() + " " + in.hasNextLine() + " " + in.nextLine() + "|" + in.hasNextInt());',
  "    try { in.nextInt(); } catch (InputMismatchException e) { IO.println(in.nextLine()); }",
  '    IO.println(in.hasNext() + " " + in.hasNextLine());',
  "    try { in.next(); } catch (NoSuchElementException e) { IO.println(e); }",
  "    try { in.nextLine(); } catch (NoSuchElementException e) { IO.println(e); }",
  '    var text = new Scanner("a, b,c").useDelimiter(",\\\\s*");',
  '    while (text.hasNext()) IO.print(text.next() + ";");',
  "    IO.println();",
  "}",
  "",
].join("\n");
await expect(
  "a Scanner gives Java's tokens, lines and exceptions",
  () => stdout(SCANNER, { stdin: "3 4.5 rest\r\nAda Lovelace\nsix 7\n\nx y" }),
  [
    "ok: 3 false 4.5| rest|",
    "Ada Lovelace",
    "java.util.InputMismatchException",
    "six true  7|false",
    "x y",
    "false false",
    "java.util.NoSuchElementException",
    "java.util.NoSuchElementException: No line found",
    "a;b;c;",
    "",
  ].join("\n"),
);
/** Prints each line it reads under its name, and sleeps before each. */
const reader = (name: string, sleep: number) =>
  [
    "void main() throws InterruptedException {",
    "    for (String line = IO.readln(); line != null; line = IO.readln()) {",
    `        IO.print("${name} ");`,
    `        Thread.sleep(${sleep});`,
    "        IO.println(line);",
    "    }",
    "}",
    "",
  ].join("\n");
const program = (name: string, sleep: number, stdin: string, options: object = {}) => {
  const uri = pkg.open(reader(name, sleep), { uri: `playground:///check/${name}/Main.java` });
  return pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", stdin },
    { timeoutMs: 120_000, ...options },
  );
};
const printed = ({ status, items }: Awaited<ReturnType<typeof program>>) =>
  `${status}: ${items.map((i) => (i.data as { text?: string }).text).join("")}`;
await expect(
  "two programs at once each read and print their own",
  async () =>
    (await Promise.all([program("A", 300, "1\n2\n3\n"), program("B", 200, "4\n5\n6\n7\n")]))
      .map(printed)
      .join(""),
  "ok: A 1\nA 2\nA 3\nok: B 4\nB 5\nB 6\nB 7\n",
);
await expect(
  "a program that is stopped while it sleeps ends alone",
  async () => {
    const stop = new AbortController();
    const other = program("B", 500, "4\n5\n6\n");
    const stopped = program("A", 100_000, "1\n", {
      signal: stop.signal,
      onItems: () => stop.abort(),
    }).catch((error: Error) => error.name);
    return `${await stopped}, ${printed(await other)}`;
  },
  "AbortError, ok: B 4\nB 5\nB 6\n",
);
await pkg.close();

// A page that can ask: the program waits for each line, and sees nothing of the next one.
const typed = await startPackage(dir, {
  roles: ["outputs"],
  variant: 0,
  features: { input: ["2", "Ada", "Grace Hopper"] },
});
await expect(
  "a program asks for each line as it reads it, and then for the end",
  () =>
    stdout(
      [
        "void main() {",
        "    var in = new Scanner(System.in);",
        '    IO.print("How many? ");',
        "    var names = new String[in.nextInt()];",
        "    in.nextLine();",
        "    for (int i = 0; i < names.length; i++) {",
        '        IO.print("Name? ");',
        "        names[i] = in.nextLine();",
        "    }",
        '    IO.println(String.join(" and ", names) + " " + in.hasNextLine() + IO.readln());',
        "}",
        "",
      ].join("\n"),
      {},
      typed,
    ),
  "ok: How many? 2\nName? Ada\nName? Grace Hopper\nAda and Grace Hopper falsenull\n",
);
await typed.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
