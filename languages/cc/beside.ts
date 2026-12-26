/**
 * The files beside the code (docs/plan.md L91) in the memory of clang and clangd: headers that the code
 * includes with `#include "greet.h"`, and sources that are compiled and linked with it: C's in C, C++'s
 * in C++.
 */
import type { TextDocument } from "@paidia/worker";
import type { LanguageId } from "./source.ts";
import type { Files } from "../wasi.ts";

export type BesideFiles = TextDocument["files"];

/** What of the files is compiled by itself. */
export const SOURCES: Record<LanguageId, RegExp> = { c: /\.c$/, cpp: /\.(?:cpp|cc|cxx)$/ };

/** A directory with the files of one document. */
export class Beside {
  readonly #files: Files;
  readonly #directory: string;
  #placed = new Map<string, string>();
  /** clangd tells a new text of a header by its time. */
  static #time = 0n;

  constructor(files: Files, directory: string) {
    this.#files = files;
    this.#directory = directory;
  }

  /** Writes the files that changed, and removes those that are gone; whether there were any. */
  place(files: BesideFiles): boolean {
    const now = new Map(files.map(({ name, text }) => [name, text]));
    let changed = false;
    for (const name of this.#placed.keys()) {
      if (now.has(name)) continue;
      const place = this.#files.place(`${this.#directory}/${name}`);
      place?.parent.entries.delete(place.name);
      changed = true;
    }
    for (const [name, text] of now) {
      if (this.#placed.get(name) === text) continue;
      const path = `${this.#directory}/${name}`;
      this.#files.write(path, text);
      const node = this.#files.find(path);
      if (node) node.changed = Beside.#time += 1_000_000_000n;
      changed = true;
    }
    this.#placed = now;
    return changed;
  }

  /** The files, for what is kept of them: another text is another key. */
  get key(): string {
    return JSON.stringify([...this.#placed]);
  }
  get names(): string[] {
    return [...this.#placed.keys()];
  }
}
