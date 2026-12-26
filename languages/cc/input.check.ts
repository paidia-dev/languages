/**
 * Checks that the reader's input reaches a C or C++ program: the `run` output takes `stdin` and
 * `argv`, and the program reads them as any program does. Run by the `c-input` and `cpp-input`
 * checks, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/cc/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints on stdout, run with the reader's input. */
async function stdout(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = pkg.open(text, { uri: "playground:///check/input" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 120_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { stream: string; text: string }).text)
    .join("");
  return { status: result.status, printed };
}

let failed = 0;
async function expect(name: string, input: { stdin?: string; argv?: string[] }, want: string) {
  const { status, printed } = await stdout(PROGRAM, input);
  if (status === "ok" && printed === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}: ${status} ${JSON.stringify(printed)}, wanted ${JSON.stringify(want)}`,
    );
  }
}

/** C, and C++ as well: each line of the input in brackets, then each argument. */
const PROGRAM = `#include <stdio.h>
int main(int argc, char *argv[]) {
  char line[100];
  while (fgets(line, sizeof line, stdin)) printf("[%s]", line);
  for (int i = 0; i < argc; i++) printf(" %s", argv[i]);
  puts(feof(stdin) ? "" : " no end");
}
`;

await expect(
  "the input's lines and the arguments reach the program",
  { stdin: "Ada Lovelace\nGrüße", argv: ["two words", "x"] },
  "[Ada Lovelace\n][Grüße] main two words x\n",
);
await expect("the next run sees neither", {}, " main\n");
await pkg.close();

/** What the program prints where the reader answers each question with the next of `lines`. */
async function asked(text: string, lines: string[]) {
  const asking = await startPackage(dir as string, {
    roles: ["outputs"],
    variant: 0,
    features: { input: lines },
  });
  const uri = asking.open(text, { uri: "playground:///check/asks" });
  const { status, items } = await asking.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 120_000 },
  );
  await asking.close();
  return `${status} ${items.map((i) => (i.data as { text: string }).text).join("")}`;
}
/** The prompt has no line's end, and the third number is not there. */
const ASKS = `#include <stdio.h>
int main(void) {
  int a, b, c;
  printf("Two numbers? ");
  int n = scanf("%d %d", &a, &b);
  printf("%d: %d, then %d\\n", n, a + b, scanf("%d", &c));
  return n - 2;
}
`;
const got = await asked(ASKS, ["2", "3"]);
if (got === "ok Two numbers? 2: 5, then -1\n")
  console.log("ok   a program without an input text asks the reader for each line");
else {
  failed++;
  console.log(`FAIL a program without an input text asks the reader: ${JSON.stringify(got)}`);
}

/** Never ends if anything of it runs once the question is over: a destructor, a `catch`, what follows. */
const STAYS = `#include <stdio.h>
static volatile int on = 1;
#ifdef __cplusplus
struct Stays { ~Stays() { while (on); } };
#endif
int main(void) {
  puts("asks");
#ifdef __cplusplus
  Stays stays;
  try { getchar(); } catch (...) {}
#else
  getchar();
#endif
  while (on);
}
`;
{
  const stopping = await startPackage(dir, {
    roles: ["outputs"],
    variant: 0,
    features: { input: ["typed"] },
  });
  const run = (text: string, stop?: AbortController) =>
    stopping
      .produce(
        {
          output: "run",
          textDocument: { uri: stopping.open(text, { uri: "playground:///check/stops" }) },
          trigger: "run",
        },
        {
          timeoutMs: 60_000,
          ...(stop && {
            signal: stop.signal,
            onItems: (items) => {
              if (JSON.stringify(items).includes("asks")) stop.abort();
            },
          }),
        },
      )
      .then(
        ({ status }) => status,
        (error: Error) => error.name,
      );
  const stopped = await run(STAYS, new AbortController());
  const next = await run("int main(void) { return 0; }\n");
  const found = `${stopped} ${next} ${stopping.restarts}`;
  await stopping.close();
  if (found === "AbortError ok 0")
    console.log("ok   Stop at a question ends the program, which does not go on");
  else {
    failed++;
    console.log(`FAIL Stop at a question ends the program: ${found}`);
  }
}
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
