/**
 * Runs a Lean program on a remote as `lean --run` does, in a process of its own: it can call
 * `IO.Process.exit`, overflow its stack or compute for ever, and Lean's server goes on. What it prints
 * comes as it prints it. Each run has an empty working directory, removed after it, and is a process
 * group of its own, which ends with the program, with Stop and with the worker: a program may start others.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { endedWith } from "../ended.ts";
import { afterMessages, OVERFLOWED, type RunProgram, withoutTrace, withMark } from "./run.ts";

/** The runner of programs for `lean`, the program, with its files in the directory `work`. */
export const programs =
  (lean: string, work: string): RunProgram =>
  async ({ text, name, stdin, argv }, print, signal) => {
    const cwd = await mkdtemp(join(work, "program-"));
    try {
      await writeFile(join(cwd, name), withMark(text));
      signal.throwIfAborted();
      return await new Promise((resolve, reject) => {
        const child = spawn(lean, ["--run", name, ...argv], { cwd, detached: true });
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
        const output = afterMessages((said) => print("stdout", said));
        // Lean goes on to print every call on the stack, megabytes of them.
        const errors = withoutTrace((said) => print("stderr", said), stop);
        child.stdout.setEncoding("utf8").on("data", output.read);
        child.stderr.setEncoding("utf8").on("data", errors.read);
        // A program that ends without reading its input closes the pipe.
        child.stdin.on("error", () => {});
        child.stdin.end(stdin);
        child.on("error", reject);
        child.on("close", (code, ended) => {
          signal.removeEventListener("abort", stop);
          process.off("exit", stop);
          if (signal.aborted) {
            reject(signal.reason);
            return;
          }
          output.end();
          if (errors.overflowed()) resolve(OVERFLOWED);
          else if (ended) resolve(`The program was ended by ${ended}.`);
          else resolve(code === 0 ? undefined : endedWith(code ?? 1));
        });
      });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  };
