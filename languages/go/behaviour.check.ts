/**
 * Checks what a Go program may do in the playground, and what the outputs say of it: input and
 * arguments, files, time zones, exit codes, a panic, a program that waits for ever, imports from
 * every pack of the library, hidden code before the reader's, and programs that run at once. Run by
 * the `go-behaviour` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/go/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { type Produced, type ProduceOptions, startPackage } from "@paidia/core/conformance";
import { lateLines } from "../late-lines.check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, {
  roles: ["outputs"],
  features: { input: ["Ada", "Grace"] },
});

type Given = { stdin?: string; argv?: string[]; firstLine?: number };

async function produce(
  output: string,
  text: string,
  { firstLine = 0, ...given }: Given = {},
  options?: ProduceOptions,
): Promise<Produced> {
  const uri = pkg.open(text);
  const trigger = output === "run" ? "run" : "change";
  try {
    return await pkg.produce(
      { output, textDocument: { uri, text, firstLine }, trigger, ...given },
      options,
    );
  } finally {
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
  }
}

/** What a run wrote, on both streams, and the places it named: `line:column message`, from 1. */
function shown({ status, items }: Produced) {
  let out = "";
  let err = "";
  const places: string[] = [];
  for (const { kind, data } of items) {
    if (kind === "text/x-ansi") {
      const { stream, text } = data as { stream: string; text: string };
      if (stream === "stderr") err += text;
      else out += text;
    } else if (kind === "application/vnd.playground.diagnostics+json")
      for (const d of data as {
        range: { start: { line: number; character: number } };
        message: string;
      }[])
        places.push(`${d.range.start.line + 1}:${d.range.start.character + 1} ${d.message}`);
  }
  return { status, out, err, places };
}

const main = (imports: string[], body: string) =>
  `package main\n\nimport (\n${imports.map((i) => `\t"${i}"\n`).join("")})\n\nfunc main() {\n${body}\n}\n`;
const run = async (text: string, given?: Given, options?: ProduceOptions) =>
  shown(await produce("run", text, given, options));
const ok = (out: string) => ({ status: "ok", out, err: "", places: [] });

const checks: [name: string, check: () => Promise<void>][] = [
  [
    "input text and arguments reach the program",
    async () => {
      const text = main(
        ["fmt", "io", "os"],
        '\tall, err := io.ReadAll(os.Stdin)\n\tfmt.Printf("%q %v %q\\n", all, err, os.Args)',
      );
      assert.deepEqual(
        await run(text, { stdin: "one\nzwei ü\n", argv: ["a b", "ç"] }),
        ok('"one\\nzwei ü\\n" <nil> ["main" "a b" "ç"]\n'),
      );
    },
  ],
  [
    "without input text, or with an empty one, the reader is asked for each line",
    async () => {
      const hello = (loop: string) =>
        main(["bufio", "fmt", "os"], `\t${loop} {\n\t\tfmt.Println("hello", lines.Text())\n\t}`);
      const lines = "lines := bufio.NewScanner(os.Stdin); lines.Scan()";
      // The first run takes one of the reader's lines, the second the rest.
      assert.deepEqual(await run(hello(`if ${lines}`)), ok("hello Ada\n"));
      assert.deepEqual(await run(hello(`for ${lines};`), { stdin: "" }), ok("hello Grace\n"));
    },
  ],
  [
    "what a program writes shows while it computes, to its last byte",
    async () => {
      const text = main(
        ["fmt", "os", "time"],
        [
          '\tos.Stdout.Write([]byte("\\xef\\xbb\\xbf"))',
          '\tfmt.Println("one")',
          '\tfmt.Println("two")',
          "\tfor start := time.Now(); time.Since(start) < time.Second; {\n\t}",
          '\tos.Stdout.Write([]byte("caf\\xc3"))',
        ].join("\n"),
      );
      let before = 0;
      let out = "";
      const onItems = (items: Produced["items"]) => {
        out += shown({ status: "ok", items }).out;
        if (out === "\uFEFFone\ntwo\n") before = performance.now();
      };
      assert.deepEqual(await run(text, {}, { onItems }), ok("\uFEFFone\ntwo\ncaf\uFFFD"));
      assert.ok(before > 0 && performance.now() - before > 900);
    },
  ],
  [
    "one that printed much and then computes shows each line as it prints it",
    async () => {
      const text = main(
        ["fmt", "time"],
        [
          "\tfor i := range 600 {",
          "\t\tfmt.Println(i)",
          "\t}",
          "\tfor start := time.Now(); time.Since(start) < time.Second/2; {",
          "\t}",
          '\tfmt.Println("step")',
          '\tfmt.Println("loss")',
          "\tfor {",
          "\t}",
        ].join("\n"),
      );
      assert.equal(await lateLines(pkg, text, 600), "step loss");
    },
  ],
  [
    "a panic gives its trace and its place",
    async () => {
      const text = main(
        ["fmt"],
        '\tvar list []int\n\tfmt.Println("so far")\n\tfmt.Println(list[len(list)])',
      );
      const { status, out, err, places } = await run(text);
      assert.equal(status, "error");
      assert.equal(out, "so far\n");
      assert.match(
        err,
        /^panic: runtime error: index out of range \[0\] with length 0\n\ngoroutine 1 \[running\]:\nmain\.main\(\)\n\t\.\/main\.go:10 /,
      );
      assert.match(err, /\nexit status 2\n$/);
      assert.deepEqual(places, ["10:2 panic: runtime error: index out of range [0] with length 0"]);
    },
  ],
  [
    "a program that waits for ever ends: a deadlock with its place, a wait for the outside without",
    async () => {
      const send = await run("package main\n\nfunc main() {\n\tmake(chan int) <- 1\n}\n");
      const said = "fatal error: all goroutines are asleep - deadlock!";
      assert.match(send.err, new RegExp(`^${said}\n\ngoroutine 1 \\[chan send\\]:\nmain.main\\(`));
      assert.deepEqual(send.places, [`4:2 ${said}`]);
      const goexit = await run(main(["runtime"], "\truntime.Goexit()"));
      assert.equal(
        goexit.err,
        "fatal error: no goroutines (main called runtime.Goexit) - deadlock!\nexit status 2\n",
      );
      const waits = (thing: string, place = "") => ({
        ...ok(""),
        err: `The program waits for a ${thing}, and none can come from outside: it ends here.${place}\n`,
      });
      assert.deepEqual(
        await run(main(["net/http"], '\tprintln(http.ListenAndServe(":8080", nil))')),
        waits("connection"),
      );
      const signal = "\tc := make(chan os.Signal, 1)\n\tsignal.Notify(c, os.Interrupt)\n\t<-c";
      assert.deepEqual(
        await run(main(["os", "os/signal"], signal)),
        waits("signal", " `main` waits at line 11."),
      );
      // Two ends that both read, and a lock that is never free beside a server.
      const silent = [
        '\tlistener, _ := net.Listen("tcp", "localhost:9000")',
        "\tgo func() {",
        "\t\tserver, _ := listener.Accept()",
        "\t\tserver.Read(make([]byte, 1))",
        "\t}()",
        '\tclient, _ := net.Dial("tcp", "localhost:9000")',
        "\tclient.Read(make([]byte, 1))",
      ].join("\n");
      assert.deepEqual(await run(main(["net"], silent)), waits("connection"));
      const locked = "\thttptest.NewServer(nil)\n\tvar mu sync.Mutex\n\tmu.Lock()\n\tmu.Lock()";
      assert.deepEqual(
        await run(main(["net/http/httptest", "sync"], locked)),
        waits("connection", " `main` waits at line 12."),
      );
    },
  ],
  [
    "an exit code ends the output as `go run` does",
    async () => {
      const text = main(["os"], "\tdefer println(1)\n\tos.Exit(3)");
      assert.deepEqual(await run(text), {
        status: "error",
        out: "",
        err: "exit status 3\n",
        places: [],
      });
    },
  ],
  [
    "recursion without end is an error, and the worker goes on",
    async () => {
      const text =
        "package main\n\nfunc f(n int) int { return f(n+1) + 1 }\n\nfunc main() { println(f(0)) }\n";
      const { status, err } = await run(text);
      assert.equal(status, "error");
      assert.match(err, /stack overflow|stack exceeds/);
      assert.deepEqual(await run(main(["fmt"], "\tfmt.Println(1)")), ok("1\n"));
    },
  ],
  [
    "files last as long as the run",
    async () => {
      const text = main(
        ["fmt", "os", "path/filepath", "time"],
        [
          '\tfmt.Println(filepath.Glob("*"))',
          '\tif err := os.MkdirAll("a/b", 0o755); err != nil { panic(err) }',
          '\tif err := os.WriteFile("a/b/c.txt", []byte("text"), 0o644); err != nil { panic(err) }',
          '\tif err := os.Rename("a/b/c.txt", "a/d.txt"); err != nil { panic(err) }',
          '\terr := filepath.Walk(".", func(path string, info os.FileInfo, err error) error {',
          "\t\tfmt.Println(path, info.IsDir(), info.Size() == 4)",
          "\t\treturn err",
          "\t})",
          '\t_, missing := os.ReadFile("a/b/c.txt")',
          "\tfmt.Println(err, missing)",
          '\ttext, err := os.ReadFile("a/d.txt")',
          "\tfmt.Println(string(text), err)",
          '\tonly, _ := os.Open("a/d.txt")',
          '\t_, err = only.Write([]byte("more"))',
          '\ttemporary, _ := os.CreateTemp("", "x")',
          "\twriting, _ := os.OpenFile(temporary.Name(), os.O_WRONLY, 0)",
          "\t_, unread := writing.Read(make([]byte, 1))",
          "\tfmt.Println(err, unread != nil, only.Truncate(0))",
          '\tberlin, err := time.LoadLocation("Europe/Berlin")',
          "\tsummer := time.Date(2026, 7, 1, 12, 0, 0, 0, time.UTC)",
          '\tfmt.Println(summer.In(berlin), err, os.RemoveAll("a"))',
        ].join("\n"),
      );
      const wanted = ok(
        [
          "[] <nil>",
          ". true false",
          "a true false",
          "a/b true false",
          "a/d.txt false true",
          "<nil> open a/b/c.txt: No such file or directory",
          "text <nil>",
          "write a/d.txt: Bad file number true truncate a/d.txt: Invalid argument",
          "2026-07-01 14:00:00 +0200 CEST <nil> <nil>",
          "",
        ].join("\n"),
      );
      assert.deepEqual(await run(text), wanted);
      assert.deepEqual(await run(text), wanted);
    },
  ],
  [
    "each pack of the library links and runs, and a client reaches the program's own server",
    async () => {
      const text = main(
        [
          "fmt",
          "go/parser",
          "html/template",
          "io",
          "net",
          "net/http",
          "net/http/httptest",
          "os",
          "testing",
        ],
        [
          '\texpression, err := parser.ParseExpr("a + b")',
          '\tfmt.Printf("%T %v\\n", expression, err)',
          '\tpage := template.Must(template.New("").Parse("<p>{{.}}</p>\\n"))',
          '\tif err := page.Execute(os.Stdout, "a < b"); err != nil { panic(err) }',
          "\thandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {",
          "\t\tw.WriteHeader(http.StatusTeapot)",
          '\t\tfmt.Fprint(w, r.URL.Query().Get("q"))',
          "\t})",
          "\tserver := httptest.NewServer(handler)",
          "\tdefer server.Close()",
          "\t_, port, _ := net.SplitHostPort(server.Listener.Addr().String())",
          '\tanswer, err := http.Get("http://localhost:" + port + "/?q=x+y")',
          "\tif err != nil { panic(err) }",
          "\tbody, _ := io.ReadAll(answer.Body)",
          "\tfmt.Println(answer.StatusCode, string(body))",
          "\tfmt.Println(testing.AllocsPerRun(1, func() {}))",
          '\t_, err = net.Dial("tcp", "192.0.2.1:80")',
          "\tfmt.Println(err)",
        ].join("\n"),
      );
      assert.deepEqual(await run(text), {
        ...ok(
          "*ast.BinaryExpr <nil>\n<p>a &lt; b</p>\n418 x y\n0\ndial tcp 192.0.2.1:80: address 192.0.2.1:80: connect: Connection refused\n",
        ),
        err: "A program here has no network: it reaches only its own servers.\n",
      });
    },
  ],
  [
    "an import the library does not have is named",
    async () => {
      const { status, places } = await run(main(["github.com/a/b", "internal/abi"], "\tb.C()"));
      assert.equal(status, "error");
      assert.deepEqual(places.slice(0, 2), [
        "4:2 package github.com/a/b is not in std, and this playground has the standard library only",
        "5:2 use of internal package internal/abi not allowed",
      ]);
    },
  ],
  [
    "a program without main says so",
    async () => {
      const other = await run("package foo\n\nfunc main() {}\n");
      assert.deepEqual(other.places, ["1:9 package foo is not a main package"]);
      assert.deepEqual(await run("package main\n"), {
        status: "error",
        out: "",
        err: "",
        places: ["1:1 function main is undeclared in the main package"],
      });
    },
  ],
  [
    "lines count from the reader's code, after a hidden setup",
    async () => {
      const setup = 'package main\n\nimport "fmt"\n\nfunc show(n int) { fmt.Println(n) }\n';
      const firstLine = setup.split("\n").length - 1;
      const failed = await run(`${setup}\nfunc main() { _ = "ü"; show(x) }\n`, { firstLine });
      assert.deepEqual(failed.places, [`${firstLine + 2}:29 undefined: x`]);
      const twice = await run(`${setup}\nfunc f() {}\nfunc f() {}\nfunc show() {}\n`, {
        firstLine,
      });
      assert.deepEqual(twice.places.sort(), [
        `${firstLine + 3}:6 f redeclared in this block\nmain.go:2:6: other declaration of f`,
        `${firstLine + 4}:6 show redeclared in this block\nother declaration of show, in the page's hidden code`,
      ]);
      const none = await run(`${setup}\nfunc f() {}\n`, { firstLine });
      assert.deepEqual(none.places, [
        `${firstLine + 1}:1 function main is undeclared in the main package`,
      ]);
      const panics = await run(`${setup}\nfunc main() {\n\tshow(1)\n\tpanic("no")\n}\n`, {
        firstLine,
      });
      assert.match(
        panics.err,
        /^panic: no\n\ngoroutine 1 \[running\]:\nmain\.main\(\)\n\tmain\.go:4 /,
      );
      assert.deepEqual(panics.places, [`${firstLine + 4}:2 panic: no`]);
      const { places } = shown(
        await produce("optimizer", `${setup}\nfunc main() { show(1) }\n`, { firstLine }),
      );
      assert.equal(places[0], `${firstLine + 2}:19 inlining call to show`);
    },
  ],
  [
    "the assembly holds the reader's functions, linked to their lines",
    async () => {
      const setup = "package main\n\nfunc hidden() {}\n";
      const text = `${setup}\nfunc add(a, b int) int {\n\treturn a + b\n}\n\nfunc main() { println(add(1, 2)) }\n`;
      const { status, items } = await produce("assembly", text, { firstLine: 3 });
      assert.equal(status, "ok");
      const [item] = items;
      assert.ok(item);
      const { text: code, mappings } = item.data as {
        text: string;
        mappings: { from: { start: { line: number } }; to: { start: { line: number } } }[];
      };
      assert.match(code, /^TEXT\tmain\.add\(SB\).*\n\tI64Add\n.*\n\nTEXT\tmain\.main\(SB\)/s);
      const added = code.split("\n").indexOf("\tI64Add");
      const line = mappings.findLast((m) => m.from.start.line <= added)?.to.start.line;
      assert.equal(line, 5);
    },
  ],
  [
    "what a program sets on the global scope goes with it",
    async () => {
      const set = '\tjs.Global().Set("left", 1)\n\tjs.Global().Set("name", "x")';
      assert.deepEqual(await run(main(["syscall/js"], set)), ok(""));
      const get = '\tfmt.Println(js.Global().Get("left"), js.Global().Get("name"))';
      // A worker's own `name` is an empty text.
      assert.deepEqual(await run(main(["fmt", "syscall/js"], get)), ok("<undefined> \n"));
    },
  ],
  [
    "programs that run at once keep their own files, input and end, and one alone is stopped",
    async () => {
      // Each waits often enough that the others compile, start and end meanwhile.
      const text = main(
        ["fmt", "os", "syscall/js", "time"],
        [
          '\tname, line := os.Args[1], ""',
          "\tfmt.Scan(&line)",
          "\tos.Mkdir(name, 0o755)",
          "\tos.Chdir(name)",
          '\tos.WriteFile("own", []byte(name+line), 0o644)',
          "\tjs.Global().Set(name, line)",
          "\tfor i := range 40 {",
          "\t\ttime.Sleep(50 * time.Millisecond)",
          '\t\tfmt.Print(i, " ")',
          "\t}",
          '\town, _ := os.ReadFile("own")',
          "\there, _ := os.Getwd()",
          "\tfmt.Println(string(own), here, js.Global().Get(name))",
          '\tif name == "b" {\n\t\tpanic(name)\n\t}',
        ].join("\n"),
      );
      const stop = new AbortController();
      let first: ReturnType<typeof run> | undefined;
      await new Promise<void>((begun) => {
        first = run(text, { argv: ["a"], stdin: "1" }, { onItems: () => begun() });
      });
      const [a, b, c, listing] = await Promise.allSettled([
        first,
        run(text, { argv: ["b"], stdin: "2" }),
        run(
          text,
          { argv: ["c"], stdin: "3" },
          { signal: stop.signal, onItems: () => stop.abort() },
        ),
        produce("assembly", text),
      ]);
      const counted = Array.from({ length: 40 }, (_, i) => `${i} `).join("");
      const wanted = ok(`${counted}a1 /home/a 1\n`);
      assert.deepEqual(a, { status: "fulfilled", value: wanted });
      assert.ok(b.status === "fulfilled" && listing.status === "fulfilled");
      assert.deepEqual([b.value.status, b.value.out], ["error", `${counted}b2 /home/b 2\n`]);
      assert.match(b.value.err, /^panic: b\n/);
      assert.equal(listing.value.status, "ok");
      assert.equal(c.status, "rejected");
    },
  ],
];

let failed = 0;
for (const [name, check] of checks) {
  try {
    await check();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n${error instanceof Error ? error.message : error}`);
  }
}
await pkg.close();
if (failed > 0) process.exit(1);
