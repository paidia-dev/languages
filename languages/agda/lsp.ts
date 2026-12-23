/**
 * The language-server worker of the Agda package: diagnostics, hover and
 * completion. Agda has no server that needs no blocking stdin (the Agda
 * Language Server reads stdin like Agda's own interaction mode, which here
 * would need SharedArrayBuffer: the framework's docs/plan.md D7), so this is a small one
 * around Agda itself. Diagnostics and hover load the document in a fresh Agda
 * (./engine.ts) and drop it; completion needs no Agda. A classic worker (a
 * module worker made from a blob: URL does not start in Chromium inside the
 * frame's opaque origin).
 *
 * A check is synchronous, and a keystroke sends a change: diagnostics wait a
 * moment and give up when a newer version has arrived by then, so that typing
 * does not queue a check per key.
 */
import { serve } from "@paidia/worker";
import { contains, diagnosticsOf, stoppedDiagnostic } from "./convert.ts";
import { commands } from "./commands.ts";
import { loadAgda, run } from "./load.ts";
import { KEYWORDS, nameAt, namesIn } from "./names.ts";
import type { GoalContext } from "./messages.ts";

function start(agda: Awaited<ReturnType<typeof loadAgda>>) {
  const latest = new Map<string, number>();

  serve({
    name: "agda",
    version: "2.9.0",
    diagnose: async (document) => {
      latest.set(document.uri, document.version);
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (latest.get(document.uri) !== document.version) return [];
      const r = await run(agda, document.text, (f) => [commands.load(f)]);
      if (r.crash !== undefined || r.responses[0] === undefined)
        return [stoppedDiagnostic(r.crash ?? "no answer")];
      return diagnosticsOf(document.text, r.responses[0]);
    },

    hover: async (document, position) => {
      const line = document.text.split("\n")[position.line] ?? "";
      const name = nameAt(line, position.character);
      if (name === "") return null;
      // A goal shows its context. Agda numbers goals from 0; ask for the first few.
      const mark = line[position.character];
      const goalMaybe = mark === "?" || mark === "{" || mark === "!" || mark === "}";
      // An operator is declared as `_+_`.
      const candidates = /^[\p{L}\p{N}_'-]/u.test(name) ? [name] : [name, `_${name}_`];
      const r = await run(agda, document.text, (f) => [
        commands.load(f),
        ...candidates.map((c) => commands.infer(f, c)),
        ...(goalMaybe ? Array.from({ length: 10 }, (_, id) => commands.goalContext(f, id)) : []),
      ]);
      const load = r.responses[0];
      if (goalMaybe && load) {
        const goal = load.goals.find((g) => contains(document.text, g.range, position));
        const context = goal
          ? (r.responses
              .slice(1 + candidates.length)
              .map((x) => x.context)
              .find((c): c is GoalContext => c?.id === goal.id) ?? undefined)
          : undefined;
        if (goal) {
          const lines = [`?${goal.id} : ${context?.type ?? goal.type}`];
          for (const e of context?.entries ?? [])
            if (e.inScope) lines.push(`${e.name} : ${e.type}`);
          return `\`\`\`agda\n${lines.join("\n")}\n\`\`\``;
        }
      }
      for (let i = 0; i < candidates.length; i++) {
        const type = r.responses[1 + i]?.inferred;
        if (type !== undefined) return `\`\`\`agda\n${candidates[i]} : ${type}\n\`\`\``;
      }
      return null;
    },

    completion: (document) => [
      ...KEYWORDS.map((label) => ({ label, kind: 14 })),
      ...namesIn(document.text)
        .filter((name) => !KEYWORDS.includes(name))
        .map((label) => ({ label, kind: 6 })),
    ],
  });
}

void loadAgda().then(start);
