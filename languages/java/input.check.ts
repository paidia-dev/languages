/**
 * Checks that the reader's input reaches a Java program: the `run` output takes `stdin` and
 * `argv`, and the program reads the first with `IO.readln`, `System.in` or `Scanner`, the second
 * from `main`'s argument; with an empty `stdin` it asks for each line as it needs it. What `Scanner`
 * gives is what OpenJDK 25's does for the same text. Two programs that run at once, as those of
 * two playgrounds of a page do in one worker, each keep their own, and a stopped one ends alone.
 * Then what a run shows: the lines of an exception's stack count from the reader's first, a `main`
 * that Java does not start is refused, so is a program that TeaVM fails on, and a program that never
 * ends has shown what it printed.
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
/** What the program ends with: its stderr, and its diagnostics with their lines. */
async function ends(text: string, { firstLine = 0 } = {}) {
  const uri = pkg.open(text, { uri: "playground:///check/Main.java" });
  const { status, items } = await pkg.produce(
    { output: "run", textDocument: { uri, text, firstLine }, trigger: "run", stdin: "" },
    { timeoutMs: 120_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const said = items.map(({ data }) =>
    Array.isArray(data)
      ? data.map((d) => `[${d.range.start.line}: ${d.message}]`).join("")
      : (data as { text: string }).text,
  );
  return `${status}: ${said.join("")}`;
}
await expect(
  "a stack counts from the reader's first line, and marks the page's own",
  () =>
    ends(
      [
        'int half(int n) { if (n % 2 == 1) throw new IllegalArgumentException(n + " is odd");',
        "    return n / 2; }",
        "void main() {",
        "    IO.println(half(3));",
        "}",
        "",
      ].join("\n"),
      { firstLine: 2 },
    ),
  [
    'error: Exception in thread "main" java.lang.IllegalArgumentException: 3 is odd',
    "\tat Main.half(Hidden.java:1)",
    "\tat Main.main(Main.java:2)",
    "[3: java.lang.IllegalArgumentException: 3 is odd]",
  ].join("\n"),
);
await expect(
  "a private main is refused",
  () => ends("class Main {\n    private static void main(String[] args) {}\n}\n"),
  "error: [0: Java does not start a private `main`: leave out `private`.]",
);
await expect(
  "a main that needs an object nobody can make is refused",
  () => ends("class Main {\n    Main(int size) {}\n    void main() {}\n}\n"),
  "error: [0: Java starts a `main` that is not static only in a class with a constructor that takes nothing and is not private.]",
);
await expect(
  "a program without a main says how one is written",
  () => ends("class Half { int of(int n) { return n / 2; } }\n"),
  "error: [0: No main method: add `void main() { … }`.]",
);
await expect(
  "two classes with a main are named",
  () =>
    ends(
      ["A", "B"]
        .map((name) => `class ${name} { public static void main(String[] a) {} }\n`)
        .join(""),
    ),
  "error: [0: More than one class has a main method: A, B. Keep one, or make one of them public.]",
);
await expect(
  "a program that calls itself without end is said to be stopped, by the browser's words",
  () => ends("int deep(int n) { return deep(n + 1) + n; }\nvoid main() { IO.println(deep(0)); }\n"),
  "error: The browser stopped the program: Maximum call stack size exceeded\n",
);
await expect(
  "a main class may have the name of one of Java's",
  () =>
    ends(
      [
        "public class Math {",
        '    static String text = "mine";',
        "    public static void main(String[] args) {",
        "        System.out.println(Math.text);",
        '        throw new IllegalStateException("end");',
        "    }",
        "}",
        "",
      ].join("\n"),
    ),
  [
    "error: mine",
    'Exception in thread "main" java.lang.IllegalStateException: end',
    "\tat Math.main(Math.java:5)",
    "[4: java.lang.IllegalStateException: end]",
  ].join("\n"),
);
await expect(
  "a program's own exit code is said on a line apart from what it printed",
  async () => {
    const uri = pkg.open('void main() { System.err.print("half"); System.exit(3); }\n', {
      uri: "playground:///check/Main.java",
    });
    const { status, items } = await pkg.produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      { timeoutMs: 120_000 },
    );
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
    return `${status}: ${items.map((i) => `${i.id}|${(i.data as { text: string }).text}`).join("; ")}`;
  },
  "error: undefined|half; end|The program ended with exit status 3.\n",
);
await expect(
  "what javac said of a program is the answer, also when javac then fails",
  () => ends("void main() { x -> var y = 1; }\n"),
  "error: [0: lambda expression not expected here][0: cannot find symbol\n  symbol:   variable var\n  location: class Main]",
);
await expect(
  "what Java has and this playground lacks is said, a method's in javac's words first",
  () =>
    ends(
      [
        "void main() {",
        '    "x".indent(2);',
        '    new StringBuilder().repeat("x", 2);',
        "    Thread.ofVirtual();",
        "    Stream.of(1).gather(null);",
        "    ScopedValue.newInstance();",
        "    ScopedValue<Integer> value;",
        '    int x = "a";',
        "}",
        "",
      ].join("\n"),
    ),
  [
    "error: ",
    ...[
      [1, "indent(int)", "class String"],
      [2, "repeat(String,int)", "class StringBuilder"],
      [3, "ofVirtual()", "class Thread"],
      [4, "gather(<null>)", "interface Stream<Integer>"],
    ].map(
      ([line, method, location]) =>
        `[${line}: cannot find symbol\n  symbol:   method ${method}\n  location: ${location}\nOr this playground lacks it: its ${/\w+(?=<|$)/.exec(`${location}`)?.[0]} is a part of Java's.]`,
    ),
    ...[5, 6].map(
      (line) =>
        `[${line}: This playground does not have java.lang.ScopedValue: its class library is a part of Java's.]`,
    ),
    "[7: incompatible types: String cannot be converted to int]",
  ].join(""),
);
await expect(
  "threads that wait for each other end the run, which says so",
  () =>
    ends(
      [
        "final Object a = new Object(), b = new Object();",
        "void take(Object first, Object second) {",
        "    synchronized (first) {",
        "        try { Thread.sleep(20); } catch (InterruptedException e) {}",
        '        synchronized (second) { IO.println("both"); }',
        "    }",
        "}",
        "void main() {",
        "    new Thread(() -> take(a, b)).start();",
        "    new Thread(() -> take(b, a)).start();",
        '    IO.println("started");',
        "}",
        "",
      ].join("\n"),
    ),
  "error: started\nThe program was stopped: each thread that is left waits for ever, for what only another one could do (a deadlock).\n",
);
// WebAssembly allows a type 63 supertypes, Java any number of superclasses (docs/plan.md L38).
await expect(
  "a program for which TeaVM makes an invalid module is refused in words, and the next one runs",
  async () =>
    (await ends(
      [
        "class C0 {}",
        ...Array.from({ length: 69 }, (_, i) => `class C${i + 1} extends C${i} {}`),
        "void main() { IO.println(new C69() instanceof C0); }",
        "",
      ].join("\n"),
    )) + (await ends('void main() { IO.print(" next"); }\n')),
  "error: [0: TeaVM failed on this program: the browser refuses the WebAssembly that it made. The program may be right: the fault is this playground's, or it lacks a part of Java.]ok:  next",
);
await pkg.close();

const endless = await startPackage(dir, { roles: ["outputs"], variant: 0 });
await expect(
  "a program that never ends has shown what it printed",
  () =>
    new Promise((resolve) => {
      let shown = "";
      const uri = endless.open(
        [
          "void main() {",
          '    for (var word : List.of("a", "b", "c")) IO.println(word);',
          "    while (true) IO.print('.');",
          "}",
          "",
        ].join("\n"),
        { uri: "playground:///check/Main.java" },
      );
      endless
        .produce(
          { output: "run", textDocument: { uri }, trigger: "run", stdin: "" },
          {
            timeoutMs: 120_000,
            onItems: (items) => {
              shown += items.map((i) => (i.data as { text: string }).text).join("");
              if (/\.{100}/.test(shown)) resolve(shown.slice(0, 7));
            },
          },
        )
        .catch(() => resolve(shown.slice(0, 7)));
    }),
  "a\nb\nc\n.",
);
await endless.close();

// A page that can ask, its input field empty: the program waits for each line, and sees nothing of the next one.
const typed = await startPackage(dir, {
  roles: ["outputs"],
  variant: 0,
  features: { input: ["2", "Ada", "Grace Hopper"] },
});
await expect(
  "a program given its input asks for nothing, also at its end",
  () =>
    stdout("void main() { IO.println(IO.readln() + IO.readln()); }\n", { stdin: "one\n" }, typed),
  "ok: onenull\n",
);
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
      { stdin: "" },
      typed,
    ),
  "ok: How many? 2\nName? Ada\nName? Grace Hopper\nAda and Grace Hopper falsenull\n",
);
await typed.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
