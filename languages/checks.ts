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
  /** Why it failed, in the words of the test's author or of the runtime. */
  message?: string;
  /** The two values of a comparison, as the language writes them: the page names them. */
  expected?: string;
  got?: string;
  /** Its author switched it off (the framework's D237): the reason, or an empty text. `ok` is false. */
  skipped?: string;
}

/** Why a test failed. */
export type Why = Pick<Verdict, "message" | "expected" | "got">;

/** What a `check` runs with, and what it answers. */
interface Run {
  emit(items: Item[]): unknown;
  step(name: string): void;
}

const KIND = "application/vnd.playground.verdicts+json";

/** As many verdicts are sent one by one; later ones together, a few times a second. */
const EACH = 50;
const PAUSE_MS = 100;

/**
 * What begins each line of a language's own report of its tests, where that shares a stream with what the
 * program prints: another word in each check, which the program does not know.
 */
export const secret = (): string =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(36)).join("");

/** Why a test failed as one text, for what holds no more: an exception's message, a diagnostic. */
export const words = ({ message, expected, got }: Why): string =>
  [
    ...(message ? [message] : []),
    ...(expected === undefined ? [] : [`expected ${expected}, got ${got}`]),
  ].join("\n");

/**
 * A test that its author switched off. One that the reader's program can skip while it runs is a failed
 * one instead: else a program could take the tests out of the count.
 */
export const skipped = (name: string, reason = ""): Verdict => ({
  name,
  ok: false,
  skipped: reason,
});

/** The verdicts of one `check`. */
export class Checks {
  readonly #run: Run;
  readonly #verdicts: Verdict[] = [];
  #begun = false;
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
    this.#begun = true;
    this.#run.step(`the test “${name}”`);
  }

  /** A test has ended. */
  add(verdict: Verdict): void {
    this.#verdicts.push(verdict);
    if (this.#verdicts.length <= EACH || performance.now() - this.#at > PAUSE_MS) this.send();
  }

  /** All tests of the file `file` have run. The status is `error` where that is none, and a verdict says so. */
  close(file: string): "ok" | "error" {
    const none = !this.#begun && this.#verdicts.length === 0;
    if (none) this.add({ name: file, ok: false, message: "no test ran" });
    this.send();
    return none ? "error" : "ok";
  }

  /** Sends what was not sent yet. */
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

/**
 * Hears of a failure: its message, and what the language says of its place. What it answers is the message
 * that the verdict gives.
 */
export type Failed = (message: string, at: string) => string;

/**
 * Reads what a runner of tests written in the language itself reports, as it comes, and gives the verdicts.
 * Each line is an event, a space and a text, where `\\n` is a line break and `\\\\` a backslash:
 *
 *   begin NAME       a test begins
 *   ok               it has passed
 *   skip REASON      its author switched it off; the reason may be missing
 *   at TEXT          before `failed`: where, in the language's own form
 *   expected TEXT, got TEXT
 *                    before `failed`: the two values of a comparison
 *   failed MESSAGE   it has failed; without a message, the two values say why
 *   end              all tests have run
 *
 * With `mark` (`secret`) the lines share a stream with what the program prints: each begins after it, and
 * the rest is the program's.
 */
export class Report {
  /** How many tests have begun. */
  begun = 0;
  /** Whether all have run. */
  ended = false;
  readonly #checks: Checks;
  readonly #failed: Failed;
  readonly #mark: string;
  #rest = "";
  #name: string | undefined;
  #at = "";
  #values: Why = {};

  constructor(checks: Checks, failed: Failed = (message) => message, mark = "") {
    this.#checks = checks;
    this.#failed = failed;
    this.#mark = mark;
  }

  /** A piece of the report, not always whole lines. */
  write(text: string): void {
    const lines = (this.#rest + text).split("\n");
    this.#rest = lines.pop() ?? "";
    for (const line of lines) {
      // The program may have left its own line unfinished.
      const at = line.indexOf(this.#mark);
      if (at >= 0) this.#event(line.slice(at + this.#mark.length).trimEnd());
    }
  }

  /**
   * The runner is gone. The test that ran, if one did, has failed for `why`; the answer says whether
   * there was one.
   */
  stop(why: string): boolean {
    if (this.#name === undefined) return false;
    this.#end({ ok: false, message: why });
    return true;
  }

  #event(line: string): void {
    const [event = "", ...words] = line.split(" ");
    const text = words.join(" ").replace(/\\([\\n])/g, (_, c) => (c === "n" ? "\n" : "\\"));
    if (event === "begin") {
      this.begun++;
      this.#name = text;
      this.#at = "";
      this.#values = {};
      this.#checks.begin(text);
    } else if (event === "ok") this.#end({ ok: true });
    else if (event === "skip") this.#end(skipped("", text));
    else if (event === "at") this.#at = text;
    else if (event === "expected" || event === "got")
      this.#values = { ...this.#values, [event]: text };
    else if (event === "failed") {
      const message = this.#failed(text, this.#at);
      this.#end({ ok: false, ...(message ? { message } : {}), ...this.#values });
    } else if (event === "end") this.ended = true;
  }

  #end(result: Partial<Verdict> & Pick<Verdict, "ok">): void {
    this.#checks.add({ ...result, name: this.#name ?? "" });
    this.#name = undefined;
  }
}
