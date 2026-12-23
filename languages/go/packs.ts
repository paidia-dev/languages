/**
 * What the toolchain asks of the library's packs: each by name, once while it is there, and again
 * after a download that failed (the framework's D189: the page fetches a lazy file when asked and
 * answers the next ask afresh).
 */

/** `get` for each name once; a promise that rejected is forgotten, so the next ask begins again. */
export function remembered<T>(get: (name: string) => Promise<T>): (name: string) => Promise<T> {
  const known = new Map<string, Promise<T>>();
  return (name) => {
    let asked = known.get(name);
    if (asked === undefined) {
      const fresh = get(name);
      asked = fresh;
      known.set(name, fresh);
      fresh.catch(() => {
        if (known.get(name) === fresh) known.delete(name);
      });
    }
    return asked;
  };
}
