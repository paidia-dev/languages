/**
 * Checks what a Go program may do in the playground, and what the outputs say of it: input and
 * arguments, files, timers, exit codes, a panic, imports from every pack of the library, hidden
 * code before the reader's, and two outputs asked for at once. Run by the `go-behaviour` check,
 * under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/go/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { type Produced, startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, {
  roles: ["outputs"],
  features: { input: ["Ada", "Grace"] },
});

type Given = { stdin?: string; argv?: string[]; firstLine?: number };

async function produce(output: string, text: string, given: Given = {}): Promise<Produced> {
  const uri = pkg.open(text);
  const trigger = output === "run" ? "run" : "change";
  const result = await pkg.produce({ output, textDocument: { uri }, trigger, ...given });
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return result;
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
const run = async (text: string, given?: Given) => shown(await produce("run", text, given));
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
    "without input text the reader is asked for each line",
    async () => {
      const text = main(
        ["bufio", "fmt", "os"],
        '\tfor lines := bufio.NewScanner(os.Stdin); lines.Scan(); {\n\t\tfmt.Println("hello", lines.Text())\n\t}',
      );
      assert.deepEqual(await run(text), ok("hello Ada\nhello Grace\n"));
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
        ["fmt", "os", "path/filepath"],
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
          '\ttemporary, err := os.CreateTemp("", "x")',
          '\tfmt.Println(temporary != nil, err, os.RemoveAll("a"))',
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
          "true <nil> <nil>",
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
          '\tanswer, err := http.Get(server.URL + "/?q=x+y")',
          "\tif err != nil { panic(err) }",
          "\tbody, _ := io.ReadAll(answer.Body)",
          "\tfmt.Println(answer.StatusCode, string(body))",
          "\tfmt.Println(testing.AllocsPerRun(1, func() {}))",
        ].join("\n"),
      );
      assert.deepEqual(await run(text), ok("*ast.BinaryExpr <nil>\n<p>a &lt; b</p>\n418 x y\n0\n"));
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
      const text =
        "package main\n\nfunc add(a, b int) int {\n\treturn a + b\n}\n\nfunc main() { println(add(1, 2)) }\n";
      const { status, items } = await produce("assembly", text);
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
      assert.equal(line, 3);
    },
  ],
  [
    "two outputs at once do not disturb each other",
    async () => {
      const text = main(
        ["fmt", "time"],
        '\tfor i := range 20 {\n\t\ttime.Sleep(20 * time.Millisecond)\n\t\tfmt.Print(i, " ")\n\t}',
      );
      const [first, second, listing] = await Promise.all([
        run(text),
        run(text),
        produce("assembly", text),
      ]);
      const wanted = ok(Array.from({ length: 20 }, (_, i) => `${i} `).join(""));
      assert.deepEqual([first, second, listing.status], [wanted, wanted, "ok"]);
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
