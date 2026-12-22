/** The files of a package both workers read (modules/languages/_dotnet/default.nix makes them). */
import type { OutputDecl } from "@paidia/protocol";
import { unpack } from "./pack.ts";

export interface Config {
  /** The package's language, which its messages name as their source: `csharp` or `fsharp`. */
  language: "csharp" | "fsharp";
  version: string;
  outputs: OutputDecl[];
}

const get = async (path: string) => {
  const answer = await fetch(path);
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return answer;
};

export const json = <T>(path: string) => get(path).then((answer) => answer.json() as Promise<T>);

const bytes = (path: string) => get(path).then((answer) => answer.arrayBuffer());

/** The runtime, compiled once for all that start one. */
export const runtime = () =>
  bytes("dotnet.native.wasm").then((bytes) => WebAssembly.compile(bytes));

/** The files of the packs of one name (./pack-files.ts), by their own names. */
async function packed(name: string): Promise<Map<string, Uint8Array>> {
  const all = await json<string[]>("packs.json");
  const packs = await Promise.all(all.filter((path) => path.startsWith(`${name}.`)).map(bytes));
  return new Map(packs.flatMap((pack) => [...unpack(new Uint8Array(pack))]));
}

/** The compiler and its server, cut to what the server needs. */
export const compilerFiles = () => packed("compiler");

/** .NET's class library, with ICU's data. */
export const library = () => packed("library");

/** What the documentation says of a member of the library, by its id, as XML: in two files. */
export const documentation = () =>
  Promise.all(
    ["documentation.1.json", "documentation.2.json"].map((path) =>
      json<Record<string, string>>(path),
    ),
  );

/** What a program is compiled against, and those of it that .NET does not bring itself. */
export async function references() {
  const [own, libraries] = await Promise.all([packed("references"), packed("libraries")]);
  return { references: new Map([...own, ...libraries]), libraries };
}
