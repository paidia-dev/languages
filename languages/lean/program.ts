/**
 * What Lean runs on a remote in a process of its own, so that Lean's server goes on whatever it does.
 *
 * - A program (`programs`), as `lean --run` does: it can call `IO.Process.exit`, overflow its stack or
 *   compute for ever. What it prints comes as it prints it.
 * - The judge of a page's proofs (`judges`): Lean makes a module of the text, and then `judge.lean` reads the
 *   page and looks at that module, in two processes where nothing of the reader's runs.
 *
 * Each has an empty working directory, removed after it, and is a process group of its own, which ends with
 * it, with Stop and with the worker: a program may start others.
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { endedWith } from "../ended.ts";
import judge from "./judge.lean?raw";
import {
  afterMessages,
  type JudgeProofs,
  OVERFLOWED,
  type RunProgram,
  withoutTrace,
  withMark,
} from "./run.ts";

/** Does `task` in a directory of its own under `work`. */
async function apart<T>(work: string, task: (cwd: string) => Promise<T>): Promise<T> {
  const cwd = await mkdtemp(join(work, "program-"));
  try {
    return await task(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

/**
 * Runs `program` in `cwd` until it has ended, and answers with its status or the signal that ended it.
 * `listen` gets the process, and what ends its group. It rejects once `signal` is aborted.
 */
function running(
  program: string,
  args: readonly string[],
  cwd: string,
  signal: AbortSignal,
  listen: (child: ChildProcessWithoutNullStreams, stop: () => void) => void,
): Promise<number | string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd, detached: true });
    const stop = () => {
      if (!child.pid) return;
      try {
        // Lean hears no other signal while it computes.
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // All of it has ended.
      }
    };
    signal.addEventListener("abort", stop, { once: true });
    process.once("exit", stop);
    // What it started may still compute, and hold its output open.
    child.on("exit", stop);
    // A program that ends without reading its input closes the pipe.
    child.stdin.on("error", () => {});
    listen(child, stop);
    child.on("error", reject);
    child.on("close", (code, ended) => {
      signal.removeEventListener("abort", stop);
      process.off("exit", stop);
      if (signal.aborted) reject(signal.reason);
      else resolve(ended ?? code ?? 1);
    });
  });
}

/** The runner of programs for `lean`, the program, with its files in the directory `work`. */
export const programs =
  (lean: string, work: string): RunProgram =>
  ({ text, name, stdin, argv }, print, signal) =>
    apart(work, async (cwd) => {
      await writeFile(join(cwd, name), withMark(text));
      const output = afterMessages((said) => print("stdout", said));
      let overflowed = () => false;
      const ended = await running(lean, ["--run", name, ...argv], cwd, signal, (child, stop) => {
        // Lean goes on to print every call on the stack, megabytes of them.
        const errors = withoutTrace((said) => print("stderr", said), stop);
        overflowed = errors.overflowed;
        child.stdout.setEncoding("utf8").on("data", output.read);
        child.stderr.setEncoding("utf8").on("data", errors.read);
        child.stdin.end(stdin);
      });
      output.end();
      if (overflowed()) return OVERFLOWED;
      if (typeof ended === "string") return `The program was ended by ${ended}.`;
      return ended === 0 ? undefined : endedWith(ended);
    });

/** What `judge.lean` ends with where the page's tests are wrong, which it has said. */
const WRONG_TESTS = 2;

/** The judge of proofs for `lean`, with its files in the directory `work`. */
export const judges =
  (lean: string, work: string): JudgeProofs =>
  ({ text, hidden, tests }, report, signal) =>
    apart(work, async (own) => {
      await writeFile(join(own, "text.lean"), text);
      // What it says is known from Lean's server.
      const made = await running(lean, ["-o", "text.olean", "text.lean"], own, signal, (child) => {
        child.stdout.resume();
        child.stderr.resume();
        child.stdin.end();
      });
      const olean = join(own, "text.olean");
      const isThere = await access(olean).then(
        () => true,
        () => false,
      );
      if (!isThere) return `Lean did not come to the end of the text (${made}).`;
      // Only now, and in a directory that nothing of the text has heard of.
      return apart(work, async (cwd) => {
        const page = ["hidden.lean", "tests.lean", "page"];
        await Promise.all([
          writeFile(join(cwd, "judge.lean"), judge),
          writeFile(join(cwd, "hidden.lean"), hidden),
          writeFile(join(cwd, "tests.lean"), tests),
        ]);
        for (const task of [
          ["page", ...page],
          ["text", ...page, olean],
        ]) {
          let problems = "";
          const args = ["--run", "judge.lean", ...task];
          const ended = await running(lean, args, cwd, signal, (child) => {
            child.stdout.setEncoding("utf8").on("data", report);
            child.stderr.setEncoding("utf8").on("data", (said) => {
              problems = (problems + said).slice(0, 4096);
            });
            child.stdin.end();
          });
          if (ended === WRONG_TESTS) return undefined;
          if (ended !== 0) return `Lean could not judge the proofs (${ended}). ${problems}`.trim();
        }
        return undefined;
      });
    });
