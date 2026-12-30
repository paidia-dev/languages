/**
 * Checks that what a page gives reaches a script: the `run` output takes `stdin` and `argv`,
 * and the files beside the code are in its directory. Run by the `shell-input` check, under Node.js
 * in the world the sandbox frame gives a worker:
 *
 *   node languages/shell/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";
import { applyItems } from "@paidia/core/items";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Input {
  stdin?: string;
  argv?: string[];
  files?: { name: string; text: string }[];
}

/** What `text` prints, run with the reader's input. */
async function printed(text: string, { files = [], ...input }: Input): Promise<string> {
  const uri = pkg.open(text, {
    uri: "playground:///check/input.sh",
    context: { firstLine: 0, codeStart: 0, afterLength: 0, files },
  });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return applyItems([], result.items)
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");
}

const CASES: { name: string; text: string; input: Input; want: string }[] = [
  {
    name: "a stdin line and arguments reach the script",
    text: 'read -r name; echo "$name|$1|$2|$#|$0"; cat\n',
    input: { stdin: "Ada\nand\nmore\n", argv: ["two words", "x"] },
    want: "Ada|two words|x|2|main.sh\nand\nmore\n",
  },
  {
    name: "a function and a loop each read their part of the input",
    text: `ask() { local line; read -r line && answer=$line; }
ask; echo "1 $answer"; while read -r line; do echo "2 $line"; ask; echo "3 $answer"; done
`,
    // Without the last line break, as a page gives it.
    input: { stdin: "a\nb\nc\nd\ne" },
    want: "1 a\n2 b\n3 c\n2 d\n3 e\n",
  },
  {
    name: "with no input the script sees an empty stdin and no arguments",
    text: 'read -r name || echo "end [$name] $#"\n',
    input: {},
    want: "end [] 0\n",
  },
  {
    name: "the files beside the code are in its directory",
    text: "wc -l < data/a.csv; ls -R\n",
    input: { files: [{ name: "data/a.csv", text: "x,1\ny,2\n" }] },
    want: "2\n.:\ndata\n\n./data:\na.csv\n",
  },
];

let failed = 0;
for (const { name, text, input, want } of CASES) {
  const got = await printed(text, input);
  if (got === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
}
await pkg.close();
if (failed > 0) process.exit(1);
