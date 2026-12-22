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

/**
 * `import(url)` of a module in text: from a blob: URL, or in Node.js (the conformance kit) from a
 * file. Gives what the module exports and its URL, which its errors' stacks name.
 */
export async function importModule(source: string): Promise<{ module: unknown; url: string }> {
  const node = nodeWorld();
  if (node) {
    const { fs, load } = node;
    const dir = fs.mkdtempSync(`${node.tmpdir}/playground-js-`);
    try {
      fs.writeFileSync(`${dir}/main.mjs`, source);
      const url = `file://${dir}/main.mjs`;
      return { module: await load(url), url };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  try {
    return { module: await import(/* @vite-ignore */ url), url };
  } catch (error) {
    // The engine's message names the blob: URL, which says nothing to the reader.
    if (error instanceof Error) error.message = error.message.split(url).join("main");
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
}
