/**
 * Runs JavaScript given as text as an ES module, by importing it: the worker's policy allows no
 * `eval`. Used by the packages whose programs become JavaScript (./execute.ts, and ClojureScript's
 * ../clojurescript/instance.ts).
 */
/** The modules of one run, each a text with a URL that another's text can import. */
export interface ModuleSpace {
  /** Adds a module; its URL. The name is a file's, where there are files. */
  add(name: string, source: string): string;
  load(url: string): Promise<unknown>;
  /** The names that the modules were added with, by their URLs. */
  names: ReadonlyMap<string, string>;
  /** Ends the URLs: nothing imports them any more. */
  close(): void;
}

/** A space with blob: URLs. */
export function moduleSpace(): ModuleSpace {
  const names = new Map<string, string>();
  return {
    add: (name, source) => {
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      names.set(url, name);
      return url;
    },
    load: (url) => import(/* @vite-ignore */ url),
    names,
    close: () => {
      for (const url of names.keys()) URL.revokeObjectURL(url);
    },
  };
}

/** Loads the program at `url` of `space`; gives what it exports. */
export async function loadUrl(space: ModuleSpace, url: string): Promise<unknown> {
  try {
    return await space.load(url);
  } catch (error) {
    throw named(error, space);
  }
}

/** An error whose message has the modules' names for their URLs, which say nothing to the reader. */
export function named(error: unknown, { names }: Pick<ModuleSpace, "names">): unknown {
  if (error instanceof Error)
    for (const [url, name] of names)
      if (error.message.includes(url)) error.message = error.message.split(url).join(name);
  return error;
}

/** `import(url)` of a module in text, in a space of its own: what it exports and its URL, which its errors' stacks name. */
export async function importModule(source: string): Promise<{ module: unknown; url: string }> {
  const space = moduleSpace();
  try {
    const url = space.add("main", source);
    return { module: await loadUrl(space, url), url };
  } finally {
    space.close();
  }
}
