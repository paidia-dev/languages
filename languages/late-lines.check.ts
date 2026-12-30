/**
 * What the behaviour checks ask of a language whose program holds the thread it prints from: one that printed
 * much, computed, printed two lines at once and then computes for ever has shown both. Nothing but the next
 * print could send what is held back, and there is none.
 */
import type { startPackage } from "@paidia/core/conformance";

/** The lines after the first `burst` that a run of `text` has shown when the last is there, or after 20 s. */
export async function lateLines(
  pkg: Awaited<ReturnType<typeof startPackage>>,
  text: string,
  burst: number,
  last = "loss",
): Promise<string> {
  const uri = pkg.open(text);
  const stop = new AbortController();
  // An item with the `id` of an earlier one takes its place.
  const texts = new Map<string, string>();
  const shown = () => [...texts.values()].join("");
  const onItems = (items: { id?: string; kind: string; data?: unknown }[]) => {
    for (const { id = `new ${texts.size}`, kind, data } of items)
      if (kind === "text/x-ansi") texts.set(id, (data as { text: string }).text);
    if (shown().endsWith(`${last}\n`)) stop.abort();
  };
  await pkg
    .produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      { timeoutMs: 20_000, onItems, signal: stop.signal },
    )
    .catch(() => {});
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return shown().split("\n").slice(burst, -1).join(" ");
}
