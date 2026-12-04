/**
 * Two OCaml packages built with `mkOcamlEngine` under different ids and with
 * different libraries (the framework's docs/plan.md D62), in both toplevel variants: each sees
 * its own library, in the toplevel and in Merlin, and not the other's, and
 * names its own id as the language of its answers. Nix's `ocaml-engines`
 * runs it:
 *
 *   node languages/ocaml/engines.check.ts <package A> <package B>
 *
 * A has id `ocaml-strings` and Astring, B has `ocaml-regex` and Re.
 */
import assert from "node:assert/strict";
import { checker, loadPackage, session } from "./harness.ts";

const failures: string[] = [];
const check = checker(failures);

const usesAstring =
  'let n = Astring.String.cuts ~sep:"," "a,b,c" |> List.length\nlet () = print_int n\n';
const usesRe =
  'let m = Re.execp (Re.compile (Re.str "b")) "abc"\nlet () = print_string (string_of_bool m)\n';

const packages = [
  {
    dir: process.argv[2],
    id: "ocaml-strings",
    aliases: ["ml-strings"],
    own: usesAstring,
    ownOutput: "3",
    other: usesRe,
    unbound: /Unbound module Re/,
  },
  {
    dir: process.argv[3],
    id: "ocaml-regex",
    aliases: ["ml-regex"],
    own: usesRe,
    ownOutput: "true",
    other: usesAstring,
    unbound: /Unbound module Astring/,
  },
];

for (const p of packages) {
  const { packageDir, manifest } = await loadPackage(p.dir, "engines.check.ts");
  await check(`${p.id}: the manifest has its own id and aliases`, () => {
    assert.equal(manifest.id, p.id);
    assert.deepEqual(manifest.aliases, p.aliases);
    return Promise.resolve();
  });
  const count = Math.max(...manifest.workers.map((w) => w.variants.length));
  for (let i = 0; i < count; i++) {
    const label = `${p.id}, variant ${i}`;
    const s = await session(packageDir, manifest, i);
    try {
      await check(
        `${label}: its library runs, and the answers are in its own language`,
        async () => {
          const run = await s.produce("run", p.own);
          assert.equal(run.status, "ok", JSON.stringify(run.items).slice(0, 300));
          assert.ok(s.text(run.items).includes(p.ownOutput), s.text(run.items));
          const answer = run.items.find((it) => it.kind === "application/vnd.playground.code+json");
          assert.ok(answer, "no answer item");
          assert.equal((answer.data as { language: string }).language, p.id);
        },
      );
      await check(`${label}: Merlin sees its library`, async () => {
        assert.deepEqual(await s.published(s.open(p.own)), []);
      });
      await check(`${label}: the other's library is unbound in the toplevel`, async () => {
        const run = await s.produce("run", p.other);
        assert.equal(run.status, "error");
        assert.match(s.diagnosticsItem(run.items)?.[0]?.message ?? "", p.unbound);
      });
      await check(`${label}: and in Merlin`, async () => {
        const published = await s.published(s.open(p.other));
        assert.match(published[0]?.message ?? "", p.unbound);
      });
    } finally {
      await s.close();
    }
  }
}

process.exit(failures.length === 0 ? 0 : 1);
