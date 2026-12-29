/**
 * The run worker of OpenQASM and Q#, on the simulator of Microsoft's Quantum Development Kit:
 *
 *   run      what the first run prints and the states that it dumps, then how often each result came, as bars
 *   circuit  Microsoft's drawing of the program's circuit (circuit.ts)
 *   steps    the program statement by statement, with the quantum state after each (steps.ts)
 *   check    a page's tests (tests.ts)
 *
 * Each output starts an instance of the kit of its own, whose random numbers begin at a seed. So a page
 * shows the same results each time, unless the reader or the page sets the seed to 0. Nothing interrupts the
 * kit: a program that never ends is the host's timeout, which starts this worker again.
 */
import { STATE_KIND } from "@paidia/protocol";
import { type ProduceContext, serve, type Server, traceItem } from "@paidia/worker";
import { cut } from "../chart.ts";
import { amplitude, bars, basis, leftItems } from "./chart.ts";
import { circuitItems } from "./circuit.ts";
import { errorItems, type Event, loadKit, programOf, ran, run, thrown, TIME } from "./engine.ts";
import { note, table } from "../show.ts";
import { stepsOf } from "./steps.ts";
import { check } from "./tests.ts";

/** The bar of the runs that end with an error. */
const FAILED = "error";
const MAX_STEPS = 500;

/** What the reader set, or the page (modules/languages/qdk.nix); a page from before Paidia 1.2 sends nothing. */
function settings({ args }: ProduceContext) {
  const {
    shots = 100,
    noise = 0,
    seed = 1,
  } = (args ?? {}) as Partial<Record<"shots" | "noise" | "seed", number>>;
  return { shots, noise: noise / 100, seed };
}

/** A result that is measurements alone, as a state is written: `[One, Zero]` as `|10⟩`, as the kit's own pages do. */
const labelOf = (result: string) =>
  /^[[(](One|Zero)(, (One|Zero))+[\])]$/.test(result)
    ? `|${(result.match(/One|Zero/g) ?? []).map((bit) => (bit === "One" ? 1 : 0)).join("")}⟩`
    : result;

async function start(): Promise<Server> {
  const fresh = await loadKit();
  return {
    name: "qdk",
    produce: {
      run: (context) => {
        const { document, emit, print, host } = context;
        const isKnown = host.kinds.includes(STATE_KIND);
        const { shots, noise, seed } = settings(context);
        const kit = fresh(seed);
        const counts = new Map<string, number>();
        const failures: Parameters<typeof errorItems>[0] = [];
        let first = true;
        const told = (event: Event) => {
          if (event.type === "Result") {
            const result = event.success ? labelOf(event.result) : FAILED;
            counts.set(result, (counts.get(result) ?? 0) + 1);
            if (!event.success && failures.length === 0) failures.push(...event.result.errors);
          } else if (!first) return;
          else if (event.type === "Message") print("stdout", `${event.message}\n`);
          else if (event.type === "DumpMachine")
            emit(leftItems({ state: new Map(Object.entries(event.state)), values: [] }, isKnown));
          else {
            const names = basis(Math.log2(event.matrix.length));
            const rows = event.matrix.map((row) => row.map((number) => amplitude(...number)));
            emit([
              table(
                ["", ...names],
                rows.map((row, i) => [names[i] ?? "", ...row]),
              ),
            ]);
          }
        };
        const program = programOf(document);
        const begun = performance.now();
        run(kit, program, told, { noise });
        first = false;
        const [result = ""] = counts.keys();
        // Then nine times as many, and so on, as long as they fit into the time.
        let done = 1;
        const wanted = ran(failures) && result !== "()" ? shots : 1;
        for (let each = performance.now() - begun; done < wanted; ) {
          const [from, more] = [performance.now(), Math.min(9 * done, wanted - done)];
          if (from - begun + more * each > TIME) break;
          run(kit, program, told, { noise, shots: more });
          each = (performance.now() - from) / more;
          done += more;
        }
        const counted = [...counts.keys()].some((label) => label !== "()" && label !== FAILED);
        return {
          status: failures.length === 0 ? "ok" : "error",
          items: [
            ...(!counted ? [] : done === 1 ? [note(result)] : bars(counts, done)),
            ...(done < wanted
              ? [note(`The time was enough for ${done} of the ${shots} runs.`)]
              : []),
            ...errorItems(failures, document),
          ],
        };
      },
      circuit: ({ document, options }) => {
        try {
          return {
            status: "ok",
            items: circuitItems(() => fresh(1), document, options["boxes"] !== "closed"),
          };
        } catch (error) {
          return { status: "error", items: errorItems(thrown(error), document) };
        }
      },
      steps: (context) => {
        const { document } = context;
        const kit = fresh(settings(context).seed);
        const { steps, more, failures } = stepsOf(kit, document, document.text, MAX_STEPS);
        const trace = steps.flatMap(({ text, range, events, ...left }, i) => {
          const items = [
            ...leftItems(left, context.host.kinds.includes(STATE_KIND), steps[i - 1]),
            ...events.flatMap((json) => {
              const event = JSON.parse(json) as Event;
              if (event.type === "Message") return [note(event.message)];
              if (event.type !== "Result" || !event.success || event.result === "()") return [];
              return [note(`Result: ${labelOf(event.result)}`)];
            }),
          ].map(({ kind, data }) => ({ kind, data }));
          if (range.start.line < document.firstLine || items.length === 0) return [];
          return [{ title: cut(text.split("\n")[0] ?? "", 100), range, items }];
        });
        return {
          status: failures.length === 0 ? "ok" : "error",
          items: [
            ...(trace.length > 0 ? [traceItem(trace, more)] : []),
            ...errorItems(failures, document),
          ],
        };
      },
      check: (context) => check(fresh, context),
    },
  };
}

serve(start());
