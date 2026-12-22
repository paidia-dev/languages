/** The files of the package that both the compiler and a program start from. */
export interface Parts {
  wasm: WebAssembly.Module;
  /** `petite.boot`, Chez Scheme's library. */
  petite: Uint8Array;
  /** `page.so`, the procedures of ./page.ss. */
  page: Uint8Array;
}

/** A file of the package. */
export const bytesOf = (name: string): Promise<Uint8Array> =>
  fetch(name).then(async (r) => new Uint8Array(await r.arrayBuffer()));

export async function loadParts(): Promise<Parts> {
  const [wasm, petite, page] = await Promise.all([
    bytesOf("chez.wasm").then((bytes) => WebAssembly.compile(bytes as Uint8Array<ArrayBuffer>)),
    bytesOf("petite.boot"),
    bytesOf("page.so"),
  ]);
  return { wasm, petite, page };
}
