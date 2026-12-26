/**
 * Runs JavaScript given as text as an ES module, by importing it: the worker's policy allows no
 * `eval`. Used by the packages whose programs become JavaScript (./execute.ts, and ClojureScript's
 * ../clojurescript/instance.ts).
 */
/** The modules of one run, each a text with a URL that another's text can import. */
export interface ModuleSpace {
  /** Adds a module; its URL. */
  add(source: string): string;
  load(url: string): Promise<unknown>;
  /** Ends the URLs: nothing imports them any more. */
  close(): void;
}

/** A space with blob: URLs. */
export function moduleSpace(): ModuleSpace {
  const urls: string[] = [];
  return {
    add: (source) => {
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

/** Loads the program at `url` of `space`; gives what it exports. */
export async function loadUrl(space: ModuleSpace, url: string): Promise<unknown> {
  try {
    return await space.load(url);
  } catch (error) {
    // The engine's message names the URL, which says nothing to the reader.
    if (error instanceof Error) error.message = error.message.split(url).join("main");
    throw error;
  }
}

/** `import(url)` of a module in text, in a space of its own: what it exports and its URL, which its errors' stacks name. */
export async function importModule(source: string): Promise<{ module: unknown; url: string }> {
  const space = moduleSpace();
  try {
    const url = space.add(source);
    return { module: await loadUrl(space, url), url };
  } finally {
    space.close();
  }
}
