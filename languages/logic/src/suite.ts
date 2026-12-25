/**
 * What a logic package is, apart from the loop that serves it: its
 * vocabulary of fragments, how it reads a cell, what it hovers and completes,
 * and one handler per output. The five suites (ordinary logic, linear logic,
 * modal logic, λ-terms, calculi given as rule files) each make one.
 */
import type { Item, Range } from "@paidia/protocol";
import type { Doc } from "./document.ts";
import type { Vocabulary } from "./fragments.ts";
import type { Failure } from "./wasm.ts";

export type Status = "ok" | "error";
export type Produced = Status | { status: Status; items?: Item[] };

export interface Context {
  /** The cell, its comments and pragma. */
  doc: Doc;
  /** The fragment it is read in: the package's default or the cell's pragma. */
  fragment: string;
  /** Streams items before the answer. */
  emit(items: Item[]): void;
}

export interface ActionContext {
  /** The session the item stands for (its `ref`). */
  args: unknown;
  action: string;
  fragment: string;
  doc: Doc;
}

/** What hover says of a token, and what completion offers for it. */
export interface TokenDoc {
  /** How it is written: `->`, `→`, `forall`. The first is what completion inserts. */
  symbols: string[];
  /** The name in the completion list. */
  title: string;
  /** One or two sentences, Markdown. */
  meaning: string;
  /** What must follow for a symbol to mean this, where it has another meaning too. */
  followed?: RegExp;
}

export interface Suite {
  vocabulary: Vocabulary;
  /** What a cell holds, for the message about one that goes on: `one sequent`. */
  holds: string;
  /** The tokens of a fragment. */
  tokens(fragment: string): TokenDoc[];
  /** Reads the cell; returns what deduxit refused it with. */
  check(doc: Doc, fragment: string): Failure | undefined;
  /** One handler per output id of the package. */
  produce: Record<string, (context: Context) => Produced | Promise<Produced>>;
  /** A button an item offered. */
  action?(context: ActionContext): Produced | Promise<Produced>;
  /** The host dropped the items with these refs. */
  release?(refs: string[]): void;
  reset?(): void;
}

export type { Range };
