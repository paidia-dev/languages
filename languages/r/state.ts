/**
 * Puts an R back to what it was after its start, for the next run: its memory, and what Emscripten's loader
 * keeps of it in JavaScript, the file system and the shared libraries.
 *
 * Why not a new R for each run: it takes half a second, and no browser gives an old one back in time. Each
 * left 5 to 25 MB, and Firefox had no room for the 146th. The same holds in WebKit for a shared library that is
 * loaded again and again: engine.ts keeps those that a program has loaded.
 */

/** A node of Emscripten's file system. `contents` is a file's bytes, or a directory's nodes by name. */
interface FileNode {
  name_next?: FileNode;
  contents?: Uint8Array | Record<string, FileNode>;
}

/** A shared library that is loaded. */
interface Library {
  exports: object;
}

/** What this file uses of Emscripten's loader (EXPORTED_RUNTIME_METHODS in modules/languages/_r/r.nix). */
export interface Loader {
  /** `nameTable` holds every node, by a hash of its name; those of one hash are linked. */
  FS: {
    nameTable: (FileNode | undefined)[];
    streams: ({ shared: object } | null)[];
    mounts: object[];
  };
  LDSO: {
    /** `__main__` is R itself; its exports are what every library may use. */
    loadedLibsByName: Record<string, Library>;
    loadedLibsByHandle: Record<number, Library>;
  };
  /** The address of every function and variable that a library asked for, by name. */
  GOT: Record<string, WebAssembly.Global>;
  wasmTable: WebAssembly.Table;
  /** Empties a slot of `wasmTable`, forgets the function's address, and notes the slot as free. */
  removeFunction(index: number): void;
  freeTableIndexes: number[];
}

/** Takes a copy of an object's own properties, and gives the way back to them. */
export function kept(object: object): () => void {
  const now = object as Record<string, unknown>;
  const was = { ...now };
  const length = Array.isArray(object) ? object.length : 0;
  return () => {
    for (const key of Object.keys(now)) if (!Object.hasOwn(was, key)) delete now[key];
    Object.assign(now, was);
    if (Array.isArray(object)) object.length = length;
  };
}

/** Notes how R is now. The function that it returns brings that back. */
export function remember(
  { FS, LDSO, GOT, wasmTable, removeFunction, freeTableIndexes }: Loader,
  memory: WebAssembly.Memory,
  exported: Record<string, (...given: number[]) => number>,
): () => void {
  const back: (() => void)[] = [];
  const keep = (object: object) => back.push(kept(object));

  // C's memory ends where `sbrk` stands. What lies beyond is zeros.
  const top = exported["emscripten_get_sbrk_ptr"] as () => number;
  const end = () => new Uint32Array(memory.buffer)[top() >> 2] as number;
  const bytes = new Uint8Array(memory.buffer).slice(0, end());
  const stack = exported["emscripten_stack_get_current"]?.() as number;
  back.push(() => {
    const used = end();
    const all = new Uint8Array(memory.buffer);
    all.set(bytes);
    all.fill(0, bytes.length, used);
    exported["_emscripten_stack_restore"]?.(stack);
  });

  for (const object of [FS, FS.nameTable, FS.streams, FS.mounts]) keep(object);
  for (const stream of FS.streams) {
    if (!stream) continue;
    keep(stream);
    keep(stream.shared);
  }
  for (const first of FS.nameTable)
    for (let node = first; node; node = node.name_next) {
      const { contents } = node;
      keep(node);
      if (contents instanceof Uint8Array) {
        const file = node;
        const copy = contents.slice();
        back.push(() => {
          file.contents = copy.slice();
        });
      } else if (contents) keep(contents);
    }

  const { loadedLibsByName, loadedLibsByHandle } = LDSO;
  for (const object of [loadedLibsByName, loadedLibsByHandle, GOT]) keep(object);
  for (const library of Object.values(loadedLibsByName)) keep(library);
  keep((loadedLibsByName["__main__"] as Library).exports);
  const addresses = Object.values(GOT).map((address) => [address, address.value] as const);
  let slots = wasmTable.length;
  back.push(() => {
    for (const [address, value] of addresses) if (address.value !== value) address.value = value;
    // A table cannot shrink. The next library takes further slots.
    for (; slots < wasmTable.length; slots++) removeFunction(slots);
    freeTableIndexes.length = 0;
  });

  return () => {
    for (const step of back) step();
  };
}
