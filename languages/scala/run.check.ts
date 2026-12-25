/**
 * Checks what a run of a Scala program shows: programs one after the other in one worker, each
 * stream, the arguments, an exception at its line, and what this playground lacks. Run by the
 * `scala-run` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/scala/run.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: run.check.ts <package-dir>");
const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** How a run ended, what it printed on each stream, and its diagnostics with their lines. */
async function run(text: string, argv: string[]): Promise<string> {
  const uri = pkg.open(text, { uri: "playground:///check/Main.scala" });
  const { status, items } = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", argv },
    { timeoutMs: 180_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  let last = "";
  const said = items.map(({ data }) => {
    if (Array.isArray(data))
      return data.map((d) => `[${d.range.start.line}: ${d.message}]`).join("");
    const { stream, text } = data as { stream: string; text: string };
    const mark = stream === last ? "" : `<${stream}>`;
    last = stream;
    return mark + text;
  });
  return `${status} ${said.join("")}`;
}

let failed = 0;
async function expect(name: string, text: string, want: string, argv: string[] = []) {
  const got = await run(text, argv);
  if (got === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
}

const HELLO = '@main def hello(): Unit = println("hi")\n';
await expect("a program that prints nothing", "@main def quiet(): Unit = ()\n", "ok ");
await expect("then one that prints", HELLO, "ok <stdout>hi\n");
await expect("and the same again", HELLO, "ok <stdout>hi\n");
await expect(
  "each way to print goes to its stream, in order",
  `@main def ways(): Unit =
  println("a")
  Console.err.println("b")
  System.out.println("c")
  System.err.println("d")
  print("e")
`,
  "ok <stdout>a\n<stderr>b\n<stdout>c\n<stderr>d\n<stdout>e",
);
await expect(
  "a @main method may be called run, and takes the reader's arguments",
  "@main def run(name: String, times: Int): Unit = println(name * times)\n",
  "ok <stdout>abab\n",
  ["ab", "2"],
);
await expect(
  "a @main method without its arguments says which are missing, in Scala's words",
  "@main def twice(n: Int): Unit = println(n * 2)\n",
  "ok <stdout>Illegal command line: more arguments expected\n",
);
await expect(
  "an exception is told at the program's line, after what was printed",
  `@main def run(): Unit =
  println("first")
  val none = List[Int]()
  println(none.head)
`,
  'error <stdout>first\n<stderr>Exception in thread "main" java.util.NoSuchElementException: head of empty list\n[3: java.util.NoSuchElementException: head of empty list]',
);
await expect(
  "a class of Java's that is not here is named where the program names it",
  "@main def run(): Unit =\n  println(java.time.LocalDate.now())\n",
  "error [1: This playground does not have java.time.LocalDate: of Java's library it has the part that Scala.js has.]",
);
await expect(
  "a constructor and a method that are not here are named by their class, at their places",
  `@main def run(): Unit =
  println(String.valueOf(1))
  val t = new Thread(() => println("t"))
  t.join()
  println(java.util.UUID.randomUUID())
`,
  `error ${[
    [2, "this constructor of java.lang.Thread"],
    [3, "java.lang.Thread.join"],
    [4, "java.security.SecureRandom, which java.util.UUID.randomUUID needs"],
  ]
    .map(
      ([line, what]) =>
        `[${line}: This playground does not have ${what}: of Java's library it has the part that Scala.js has.]`,
    )
    .join("")}`,
);
await expect(
  "the program's own exception keeps its name, and a member of null is Java's error",
  `class TypeError(m: String) extends Exception(m)
@main def run(): Unit =
  val s: String = null
  try println(s.length) catch case e: NullPointerException => throw new TypeError("value null here")
`,
  'error <stderr>Exception in thread "main" TypeError: value null here\n[3: TypeError: value null here]',
);
await expect(
  "a stack that runs over is told as Java's error, at its line",
  "def f(n: Int): Int = 1 + f(n + 1)\n@main def run(): Unit = println(f(0))\n",
  'error <stderr>Exception in thread "main" java.lang.StackOverflowError\n[0: java.lang.StackOverflowError]',
);
await expect(
  "an array is held to its length",
  "@main def run(): Unit =\n  val a = Array(1)\n  println(a(1))\n",
  'error <stderr>Exception in thread "main" java.lang.ArrayIndexOutOfBoundsException: 1\n[2: java.lang.ArrayIndexOutOfBoundsException: 1]',
);
await expect(
  "a program that reads is told that there is no input",
  "@main def run(): Unit = println(scala.io.StdIn.readLine())\n",
  "error <stderr>The program reads standard input, which this playground does not give.\n",
);
await expect("the next program runs", HELLO, "ok <stdout>hi\n");
await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
