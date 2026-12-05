/**
 * The OCaml package's time limits (the framework's docs/plan.md D57, D62), in both toplevel
 * variants, through the engine under Node, which times requests as the page
 * does: a phrase runs at most `timeoutMs` (the toplevel announces each phrase
 * as a step), not the whole document; a phrase over it is a timeout that
 * names it, and the workers start again. Nix's `ocaml-limits` runs it:
 *
 *   node languages/ocaml/limits.check.ts <built package>
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startNodeWorker } from "code-playgrounds/conformance";
import { Engine } from "code-playgrounds/conformance";
import { Client, Timeout } from "code-playgrounds/conformance";
import type { Launcher } from "code-playgrounds/core";
import { type Item, METHODS } from "@code-playgrounds/protocol";
import { checker, type Context, loadPackage } from "./harness.ts";

const { packageDir, manifest } = await loadPackage(process.argv[2], "limits.check.ts");

const failures: string[] = [];
const check = checker(failures);

/** A launcher that starts each worker in a Node worker thread, the variant whose files these are. */
const launcher: Launcher = {
  start: (id, entry, _module, files) => {
    const worker = manifest.workers.find((w) => w.id === id);
    const variant = worker?.variants.find(
      (v) =>
        v.entry === entry &&
        v.files.length === Object.keys(files).length &&
        v.files.every((f) => f.path in files),
    );
    assert.ok(variant, `no variant of ${id} with these files`);
    const node = startNodeWorker(packageDir, variant);
    return {
      channel: node.channel,
      ready: node.ready,
      onFailed: () => {},
      refused: node.refused,
      stop: () => void node.terminate(),
    };
  },
  close: () => {},
};

const count = Math.max(...manifest.workers.map((w) => w.variants.length));
for (let i = 0; i < count; i++) {
  const label = `variant ${i}`;
  const engine = new Engine({
    manifest,
    base: pathToFileURL(`${packageDir}/`),
    launch: async () => launcher,
    fetch: async (url) => new Response(await readFile(fileURLToPath(url))),
    // The first variant's probes pass; for the next, all fail.
    missing: (probes) => (i === 0 ? [] : probes),
  });
  await engine.activate();
  assert.equal(engine.state.kind === "ready" && engine.state.variant, i);
  const client = new Client(engine.channel);
  await client.request(
    "initialize",
    {
      processId: null,
      rootUri: null,
      capabilities: { experimental: { playground: { version: 1, kinds: [] } } },
    },
    { timeoutMs: 60_000 },
  ).result;
  client.notify("initialized", {});
  let counter = 0;
  const produce = async (output: "run" | "check", text: string, context?: Context) => {
    const uri = `playground:///limits/doc${++counter}.ml`;
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "ocaml", version: 1, text },
    });
    const items: Item[] = [];
    const result = await engine.produce(
      {
        output,
        textDocument: { uri },
        trigger: output === "run" ? "run" : "demand",
        ...(context ? { context } : {}),
      },
      (streamed) => items.push(...streamed),
    );
    return { status: result.status, items: [...items, ...(result.items ?? [])] };
  };
  const waitReady = async () => {
    for (let n = 0; n < 600 && engine.state.kind !== "ready"; n++)
      await new Promise((r) => setTimeout(r, 100));
    assert.equal(engine.state.kind, "ready");
  };
  // A busy wait of about `seconds`, on the CPU clock the toplevel has.
  const spin = "let spin s = let t = Sys.time () in while Sys.time () -. t < s do () done\n";

  try {
    await check(`${label}: the limits are per phrase and per check`, () => {
      const [run, checks] = manifest.outputs;
      assert.equal(run?.id, "run");
      assert.equal(run?.timeoutMs, 5000);
      assert.equal(checks?.id, "check");
      assert.ok((checks?.timeoutMs ?? 0) >= 10_000);
      return Promise.resolve();
    });

    await check(
      `${label}: twenty phrases of a second each run to ok, over the limit in all`,
      async () => {
        const steps: string[] = [];
        client.onNotification(METHODS.progress, (p) => steps.push((p as { step: string }).step));
        const text =
          spin +
          Array.from({ length: 20 }, (_, n) => `let () = spin 1.0; print_int ${n}\n`).join("");
        const started = Date.now();
        const run = await produce("run", text);
        const seconds = (Date.now() - started) / 1000;
        assert.equal(run.status, "ok", JSON.stringify(run.items).slice(0, 300));
        assert.ok(seconds > 5, `it took ${seconds} s: not longer than one phrase's limit`);
        assert.equal(steps.filter((s) => s.startsWith("the phrase at line ")).length, 21);
        assert.equal(steps[1], "the phrase at line 2");
        assert.equal(engine.state.kind, "ready");
      },
    );

    await check(
      `${label}: a phrase of six seconds is a timeout that names it, and the workers restart`,
      async () => {
        const started = Date.now();
        await assert.rejects(
          produce(
            "run",
            `${spin}let () = print_string "a"\nlet () = spin 6.0\nlet () = print_string "b"\n`,
          ),
          (error: unknown) =>
            error instanceof Timeout &&
            /the phrase at line 3 took longer than 5000 ms/.test(error.message),
        );
        const seconds = (Date.now() - started) / 1000;
        assert.ok(seconds < 6.5, `it took ${seconds} s: the limit did not stop it`);
        await waitReady();
        // The restarted worker runs again.
        const run = await produce("run", 'let () = print_string "again"\n');
        assert.equal(run.status, "ok");
        assert.match(
          run.items
            .map((i) => (i.kind === "text/x-ansi" ? (i.data as { text: string }).text : ""))
            .join(""),
          /again/,
        );
      },
    );

    await check(`${label}: a check of slow properties is timed per check`, async () => {
      // Three checks of 4 s: 12 s in all, over the check's limit of 10 s for one.
      const tests: Context = [
        {
          name: "tests.ml",
          role: "tests",
          text: `${spin}${[1, 2, 3].map((n) => `let () = Check.holds "slow ${n}" (fun () -> spin 4.0; true)\n`).join("")}`,
        },
      ];
      const result = await produce("check", "let add a b = a + b\n", tests);
      assert.equal(result.status, "ok");
      const verdicts = result.items.find(
        (it) => it.kind === "application/vnd.playground.verdicts+json",
      )?.data as { name: string; ok: boolean }[] | undefined;
      assert.deepEqual(
        verdicts?.map((v) => [v.name, v.ok]),
        [
          ["slow 1", true],
          ["slow 2", true],
          ["slow 3", true],
        ],
      );
    });

    await check(`${label}: a check that spins is a timeout that names it`, async () => {
      const tests: Context = [
        {
          name: "tests.ml",
          role: "tests",
          text: `${spin}let () = Check.equal "ready" ~expected:1 (fun () -> 1)\nlet () = Check.holds "stuck" (fun () -> spin 12.0; true)\n`,
        },
      ];
      await assert.rejects(
        produce("check", "let add a b = a + b\n", tests),
        (error: unknown) =>
          error instanceof Timeout &&
          /the check "stuck" took longer than 10000 ms/.test(error.message),
      );
      await waitReady();
    });
  } finally {
    client.close();
    engine.close();
  }
}

process.exit(failures.length === 0 ? 0 : 1);
