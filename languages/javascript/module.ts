/**
 * Runs JavaScript given as text as an ES module, by importing it: the worker's policy allows no
 * `eval`. Used by the packages whose programs become JavaScript (./execute.ts, and ClojureScript's
 * ../clojurescript/instance.ts).
 */
let node: ReturnType<typeof findNode> | null | undefined;

/**
 * Under the conformance kit's Node world (the framework's docs/protocol.md §3.1), never in a
 * browser: Node cannot import a blob: URL, nor `import()` from this script,
 * so a module goes through a file and the main context's loader. The loader
 * is experimental, and Node says so once, which must not reach a program's
 * output: `warmUp` makes that happen at start.
 */
function nodeWorld() {
  if (node === undefined) node = findNode();
  return node;
}

function findNode() {
  const getBuiltinModule = (
    globalThis as { playground?: { node?: { getBuiltinModule: typeof process.getBuiltinModule } } }
  ).playground?.node?.getBuiltinModule;
  const fs = getBuiltinModule?.("node:fs");
  const vm = getBuiltinModule?.("node:vm");
  if (!fs || !vm) return null;
  const load = vm.runInThisContext("(url) => import(url)", {
    importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
  }) as (url: string) => Promise<unknown>;
  return { fs, load, tmpdir: getBuiltinModule?.("node:os")?.tmpdir() ?? "/tmp" };
}

/** Lets Node's note about its loader pass before the first run (it comes at the first import, on a later tick). */
export async function warmUp(): Promise<void> {
  await nodeWorld()?.load("data:text/javascript,");
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** The modules of one run, each a text with a URL that another's text can import. */
export interface ModuleSpace {
  /** Adds a module; its URL. The name is a file's, where there are files. */
  add(name: string, source: string): string;
  load(url: string): Promise<unknown>;
  /** Ends the URLs: nothing imports them any more. */
  close(): void;
}

/** A space with blob: URLs, or in Node.js (the conformance kit) with files. */
export function moduleSpace(): ModuleSpace {
  const node = nodeWorld();
  if (node) {
    const { fs, load } = node;
    const dir = fs.mkdtempSync(`${node.tmpdir}/playground-js-`);
    return {
      add: (name, source) => {
        const file = `${dir}/${name.replace(/\.js$/, "")}.mjs`;
        fs.writeFileSync(file, source);
        return `file://${file}`;
      },
      load,
      close: () => fs.rmSync(dir, { recursive: true, force: true }),
    };
  }
  const urls: string[] = [];
  return {
    add: (_, source) => {
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      urls.push(url);
      return url;
    },
    load: (url) => import(/* @vite-ignore */ url),
    close: () => {
      for (const url of urls) URL.revokeObjectURL(url);
    },
  };
}

/** Loads a program that is `source`, in `space`; gives what it exports and its URL, which its errors' stacks name. */
export async function loadProgram(
  space: ModuleSpace,
  source: string,
): Promise<{ module: unknown; url: string }> {
  const url = space.add("main", source);
  try {
    return { module: await space.load(url), url };
  } catch (error) {
    // The engine's message names the URL, which says nothing to the reader.
    if (error instanceof Error) error.message = error.message.split(url).join("main");
    throw error;
  }
}

/** `import(url)` of a module in text, in a space of its own. */
export async function importModule(source: string): Promise<{ module: unknown; url: string }> {
  const space = moduleSpace();
  try {
    return await loadProgram(space, source);
  } finally {
    space.close();
  }
}
