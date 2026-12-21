/**
 * What the two workers of a package share: which of the two languages it is, and how the
 * toolchain is loaded before the first message (the framework's docs/protocol.md §3.1).
 */
import type { OutputDecl } from "@paidia/protocol";
import type { LanguageId } from "./source.ts";
import { loadToolchain, type Toolchain } from "./toolchain.ts";

/** `config.json`, written by modules/languages/cc.nix. */
export interface Config {
  id: LanguageId;
  version: string;
  outputs: OutputDecl[];
}

const { playground } = globalThis as unknown as {
  playground: { starting(promise: PromiseLike<unknown>): void };
};

export function start(serving: (toolchain: Toolchain, config: Config) => unknown): void {
  const load = async () => {
    const config = (await (await fetch("config.json")).json()) as Config;
    serving(await loadToolchain(config.id), config);
  };
  playground.starting(load());
}
