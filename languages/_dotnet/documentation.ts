/**
 * Gathers what the documentation files of libraries (`<member name="M:System.Math.Abs(…)">`) say in
 * their summaries and of what is returned, by the member's id, as the servers ask for it
 * (./server/Docs.cs). The rest, two thirds of the text, the editor does not show.
 *
 *   node languages/_dotnet/documentation.ts <out> <file.xml>...
 *
 * writes `<out>.1.json` and `<out>.2.json`: a file of the package over 16 MiB would be cut into parts,
 * which web servers do not compress.
 */
import { readFileSync, writeFileSync } from "node:fs";

/** The summaries of one file, as pieces of its XML. */
export function summaries(xml: string): [id: string, said: string][] {
  const found: [string, string][] = [];
  for (const [, id, body] of xml.matchAll(/<member name="([^"]+)">(.*?)<\/member>/gs)) {
    const said = [...(body ?? "").matchAll(/<(summary|returns)>.*?<\/\1>/gs)]
      .map(([piece]) => piece.replace(/\s+/g, " "))
      .join("");
    if (id && said !== "") found.push([id, said]);
  }
  return found;
}

if (import.meta.main) {
  const [out, ...files] = process.argv.slice(2);
  if (!out) throw new Error("usage: documentation.ts <out> <file.xml>...");
  const all = files.flatMap((file) => summaries(readFileSync(file, "utf8")));
  const half = Math.ceil(all.length / 2);
  for (const [at, some] of [all.slice(0, half), all.slice(half)].entries()) {
    const text = JSON.stringify(Object.fromEntries(some));
    if (Buffer.byteLength(text) > 16 * 2 ** 20)
      throw new Error("documentation: raise the number of files");
    writeFileSync(`${out}.${at + 1}.json`, text);
  }
}
