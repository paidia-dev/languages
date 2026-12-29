/**
 * What the OCaml and OxCaml packages' behaviour checks share: a session on a
 * built package, in one toplevel variant, under Node. It opens documents and
 * asks for their outputs through the protocol, as the host does.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import { applyChanges, type Item, type Manifest, type Range } from "@paidia/protocol";

/** The built package in `dir`, as its manifest and path. */
export async function loadPackage(dir: string | undefined, script: string) {
  if (!dir) {
    console.error(`usage: ${script} <package-dir>`);
    process.exit(2);
  }
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
  return { packageDir: dir, manifest };
}

/** Runs `f` and prints its outcome; a failure is added to `failures`. */
export function checker(failures: string[]) {
  return async (name: string, f: () => Promise<void>) => {
    try {
      await f();
      console.log(`ok   ${name}`);
    } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
}

/**
 * Each run's `Scanf` reads that run's input from its start, whatever the runs before read or left: the
 * library keeps a buffer and an end of its own, for as long as the toplevel lives.
 */
export async function checkScanf({ produce, text }: Awaited<ReturnType<typeof session>>) {
  const sum = 'let () = Scanf.scanf " %d %d" (fun a b -> print_int (a + b))\n';
  const all =
    "let () =\n  let rec go () =\n" +
    '    match Scanf.scanf " %d" Fun.id with\n' +
    '    | n -> Printf.printf "%d," n; go ()\n    | exception End_of_file -> print_string "end"\n' +
    "  in\n  go ()\n";
  const one = 'let () = Scanf.scanf " %d" print_int\n';
  const fails =
    'let () = try Scanf.scanf " %d" print_int with Scanf.Scan_failure said -> print_string said\n';
  const shown: string[] = [];
  for (const [program, stdin] of [
    [sum, "3 4\n5\n6\n"],
    [sum, "10 20"],
    [all, "1 2 3"],
    [sum, "10 20"],
    [one],
    [one, "42"],
    // A failure tells how many characters were read.
    [fails, "x"],
    [fails, "x"],
  ] as const) {
    const run = await produce("run", program, stdin === undefined ? {} : { stdin });
    shown.push(text(run.items));
  }
  const failed = "scanf: bad input at char number 0: character 'x' is not a decimal digit";
  assert.deepEqual(shown, [
    "7",
    "30",
    "1,2,3,end",
    "30",
    "The program runs without input.\nException: End_of_file.",
    "42",
    failed,
    failed,
  ]);
}

/**
 * Merlin's references tell a name from another one that hides it, a rename keeps what the program means or is
 * refused, and there is help with a call's next argument and a match's missing cases.
 */
export async function checkMerlin({ open, request }: Awaited<ReturnType<typeof session>>) {
  const text =
    "type t = { x : int }\nlet x = 1\nlet f ~x = { x }\nlet a = f ~x\nlet y = x + List.length []\n";
  const at = (text: string, line: number, character: number) => ({
    textDocument: { uri: open(text) },
    position: { line, character },
  });
  const places = async (includeDeclaration: boolean) =>
    (
      (await request("textDocument/references", {
        ...at(text, 4, 8),
        context: { includeDeclaration },
      })) as { range: Range }[]
    ).map(({ range: { start } }) => `${start.line}:${start.character}`);
  // Neither the parameter that hides it nor the field.
  assert.deepEqual(await places(true), ["1:4", "3:11", "4:8"]);
  assert.deepEqual(await places(false), ["3:11", "4:8"]);

  const renamed = async (line: number, character: number, newName: string) => {
    const place = at(text, line, character);
    const answer = (await request("textDocument/rename", { ...place, newName })) as {
      changes: Record<string, { range: Range; newText: string }[]>;
    } | null;
    // From the last to the first, so that no change moves the next one's place.
    const edits = answer?.changes[place.textDocument.uri]?.toReversed();
    return edits
      ? applyChanges(
          text,
          edits.map(({ range, newText }) => ({ range, text: newText })),
        )
      : null;
  };
  // The parameter: its label and the field keep their name. Then the field: the parameter keeps its.
  assert.equal(await renamed(2, 7, "z"), text.replace("~x = { x }", "~x:z = { x = z }"));
  assert.equal(
    await renamed(0, 11, "z"),
    text.replace("{ x : int }", "{ z : int }").replace("{ x }", "{ z = x }"),
  );
  // One that a later definition would hide, two that cannot stand there, and a library's function.
  for (const [line, character, name] of [
    [1, 4, "f"],
    [1, 4, "let"],
    [0, 11, "X"],
    [4, 17, "size"],
  ] as const)
    assert.equal(await renamed(line, character, name), null, name);

  const call = "let a = List.map succ ";
  const help = (await request("textDocument/signatureHelp", at(call, 0, call.length))) as {
    signatures: { label: string; parameters: { label: [number, number] }[] }[];
    activeParameter: number;
  } | null;
  const signature = help?.signatures[0];
  assert.equal(signature?.label, "List.map : (int -> int) -> int list -> int list");
  const next = signature.parameters[help?.activeParameter ?? -1];
  assert.equal(signature.label.slice(...(next?.label ?? [0, 0])), "int list");

  const { textDocument, position } = at("let f l = match l with [] -> 0\n", 0, 23);
  const actions = (await request("textDocument/codeAction", {
    textDocument,
    range: { start: position, end: position },
    context: { diagnostics: [] },
  })) as { edit: { changes: Record<string, { newText: string }[]> } }[];
  const [cases] = actions[0]?.edit.changes[textDocument.uri] ?? [];
  assert.equal(cases?.newText.trim(), "| _::_ -> _");
}

/** A session on the package with the toplevel variant `variantIndex` (the last one if fewer). */
export async function session(packageDir: string, manifest: Manifest, variantIndex: number) {
  const pkg = await startPackage(packageDir, {
    variant: Math.min(
      variantIndex,
      Math.max(...manifest.workers.map((w) => w.variants.length)) - 1,
    ),
  });
  let counter = 0;
  const open = (text: string) =>
    pkg.open(text, { uri: `playground:///behaviour/doc${++counter}.ml` });
  /** An output of a text whose first `firstLine` lines are the page's, checked with `tests`. */
  const produce = async (
    output: string,
    text: string,
    {
      firstLine = 0,
      ...given
    }: { firstLine?: number; tests?: string; stdin?: string; argv?: string[] } = {},
  ) => {
    const uri = open(text);
    return pkg.produce(
      {
        output,
        textDocument: { uri, text, firstLine },
        trigger: "run",
        ...given,
      },
      { timeoutMs: 60_000 },
    );
  };
  const text = (items: Item[]) =>
    items
      .map((i) =>
        i.kind === "text/x-ansi" || i.kind === "application/vnd.playground.code+json"
          ? (i.data as { text: string }).text
          : "",
      )
      .join("");
  const diagnosticsItem = (items: Item[]) =>
    items.find((i) => i.kind === "application/vnd.playground.diagnostics+json")?.data as
      | {
          range: {
            start: { line: number; character: number };
            end: { line: number; character: number };
          };
          severity: number;
          message: string;
        }[]
      | undefined;
  const verdicts = (items: Item[]) =>
    items.find((i) => i.kind === "application/vnd.playground.verdicts+json")?.data as
      | { name: string; ok: boolean; message?: string; expected?: string; got?: string }[]
      | undefined;
  return {
    produce,
    open,
    /** A request to the servers, by its JSON-RPC method; its answer, unchecked. */
    request: pkg.request,
    notify: pkg.notify,
    /** What the servers' `initialize` answered. */
    capabilities: pkg.initialized.capabilities ?? {},
    text,
    diagnosticsItem,
    verdicts,
    published: (uri: string) =>
      pkg.diagnostics(uri, { timeoutMs: 120_000 }) as Promise<
        {
          severity: number;
          message: string;
          range: { start: { line: number; character: number } };
        }[]
      >,
    close: pkg.close,
  };
}
