/**
 * What the `check` outputs of the languages share (docs/plan.md L67; the framework's D193): a page's
 * tests, one verdict each, in the order they ran. A verdict is sent when its test ends, so that a
 * test that never ends leaves those before it on the page. Each test is a step of the run: the host
 * counts its limit from there, and names the test in what it says of a timeout.
 */
import type { Item } from "@paidia/protocol";

export interface Verdict {
  /** The name the author gave the test. */
  name: string;
  ok: boolean;
  /** Why it failed: the test's own message, what was expected and what came. */
  message?: string;
}

/** What a `check` runs with, and what it answers. */
interface Run {
  emit(items: Item[]): unknown;
  step(name: string): void;
}

const KIND = "application/vnd.playground.verdicts+json";

/** As many verdicts are sent one by one; later ones together, a few times a second. */
const EACH = 50;
const PAUSE_MS = 100;

/** The page's tests, or nothing where the document has none: `check` then gives no verdict. */
export function testsOf(context: readonly { role: string; text: string }[]): string | undefined {
  const texts = context.filter((c) => c.role === "tests").map((c) => c.text);
  return texts.length === 0 ? undefined : texts.join("\n");
}

/** The words of a failed comparison, after the test's own message if it has one. */
export const unequal = (expected: string, got: string, message?: string): string =>
  [
    ...(message ? [message] : []),
    // Each on a line of its own where one of them takes several.
    /\n/.test(expected + got)
      ? `expected\n${expected}\ngot\n${got}`
      : `expected ${expected}, got ${got}`,
  ].join("\n");

/** The verdicts of one `check`. */
export class Checks {
  readonly #run: Run;
  readonly #verdicts: Verdict[] = [];
  #sent = 0;
  #at = 0;

  constructor(run: Run) {
    this.#run = run;
  }

  /** The verdicts so far. */
  get verdicts(): readonly Verdict[] {
    return this.#verdicts;
  }

  /** The test `name` begins. */
  begin(name: string): void {
    this.#run.step(`the test “${name}”`);
  }

  /** A test has ended. */
  add(verdict: Verdict): void {
    this.#verdicts.push(verdict);
    if (this.#verdicts.length <= EACH || performance.now() - this.#at > PAUSE_MS) this.send();
  }

  /** Sends what was not sent yet: called once more when the run is over. */
  send(): void {
    if (this.#sent === this.#verdicts.length) return;
    this.#run.emit([
      {
        kind: KIND,
        id: "verdicts",
        ...(this.#sent > 0 ? { op: "replace" as const } : {}),
        data: [...this.#verdicts],
      },
    ]);
    this.#sent = this.#verdicts.length;
    this.#at = performance.now();
  }
}
