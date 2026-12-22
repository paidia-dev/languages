/**
 * What `cache-push` pushes to the binary cache (modules/dev/cache.nix, docs/plan.md L65): the packages
 * without libraries, and the parts that a site with libraries of its own builds from. It reads
 * derivation files, so nothing is built.
 *
 *   node cache-parts.ts <sites.json>
 *
 * `{ packages: <the derivation of all packages>, named: [<that of each package of the flake>, …],
 * sites: { lua: [<the derivation of a package with libraries>, …] } }' gives a line for each output to
 * push: its store path, `<derivation>^<output>' and who takes it, `packages' or the languages. The
 * directory of all packages is not pushed: it is a copy of what is.
 *
 * The rule: a site's own is what is in the closure of its package alone, neither in that of the
 * packages without libraries nor in that of another site. What these derivations take directly, and
 * that is not itself the site's own, is a part. What a part was built from is none: a site that
 * downloads the part needs none of it. So a tool that builds libraries and is in no package without
 * them is found as well, as two sites have it. A package of the flake that one site alone has is an
 * error: it is a part, and the other site is to use it too.
 */
import { readFileSync } from "node:fs";

/** The derivations that one is built from, each with the outputs it takes. */
export type Inputs = ReadonlyMap<string, readonly string[]>;
export type Read = (derivation: string) => Inputs;

/** The derivations under `roots', themselves included, but for what `stop' says and what is under it. */
function closure(read: Read, roots: Iterable<string>, stop = (_: string) => false): Set<string> {
  const found = new Set<string>();
  const todo = [...roots];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    if (found.has(next) || stop(next)) continue;
    found.add(next);
    todo.push(...read(next).keys());
  }
  return found;
}

/**
 * The parts of one language, `<derivation>^<output>', and the site's own derivations. `common' is what
 * the packages are built from.
 */
export function parts(
  read: Read,
  common: ReadonlySet<string>,
  sites: readonly string[],
): { taken: Set<string>; owned: Set<string> } {
  const alone = sites.map((site) => closure(read, [site], (one) => common.has(one)));
  const own = (one: string) => alone.filter((site) => site.has(one)).length === 1;
  const owned = new Set(alone.flatMap((site) => [...site].filter(own)));
  const taken = new Set<string>();
  for (const one of owned)
    for (const [input, outputs] of read(one))
      if (!own(input)) for (const output of outputs) taken.add(`${input}^${output}`);
  return { taken, owned };
}

/** A derivation file: `Derive([(output,path,…),…],[(derivation,[output,…]),…],[source,…],…)'. */
function derivation(path: string): { outputs: Map<string, string>; inputs: Inputs } {
  const text = readFileSync(path, "utf8");
  const [, outputs, inputs] = /^Derive\(\[(.*?)\],\[(.*?)\],\[/s.exec(text) ?? [];
  if (outputs === undefined || inputs === undefined) throw new Error(`${path}: not a derivation`);
  return {
    outputs: new Map(
      [...outputs.matchAll(/\("([^"]*)","([^"]*)"/g)].map(([, name = "", to = ""]) => [name, to]),
    ),
    inputs: new Map(
      [...inputs.matchAll(/\("([^"]*)",\[([^\]]*)\]\)/g)].map(([, from = "", names = ""]) => [
        from,
        [...names.matchAll(/"([^"]*)"/g)].map(([, name = ""]) => name),
      ]),
    ),
  };
}

/** Every output to push, with who takes it. */
export function lines(
  read: Read,
  packages: string,
  sites: Readonly<Record<string, readonly string[]>>,
  named: readonly string[] = [],
): Map<string, string[]> {
  const common = closure(read, [packages]);
  const pushed = new Map<string, string[]>();
  const add = (output: string, who: string) => {
    const others = pushed.get(output);
    if (others === undefined) pushed.set(output, [who]);
    else others.push(who);
  };
  for (const [input, outputs] of read(packages))
    for (const output of outputs) add(`${input}^${output}`, "packages");
  for (const [language, given] of Object.entries(sites)) {
    if (new Set(given).size < 2 || given.some((site) => common.has(site)))
      throw new Error(
        `${language}: \`sites' of its checks needs two packages with libraries, not the same`,
      );
    const { taken, owned } = parts(read, common, given);
    const missed = named.filter((one) => owned.has(one) && !given.includes(one));
    if (missed.length > 0)
      throw new Error(`${language}: only one of its \`sites' is built from ${missed.join(", ")}`);
    for (const output of taken) add(output, language);
  }
  return pushed;
}

if (import.meta.main) {
  const files = new Map<string, ReturnType<typeof derivation>>();
  const file = (path: string) => {
    const known = files.get(path) ?? derivation(path);
    files.set(path, known);
    return known;
  };
  const { packages, sites, named } = JSON.parse(readFileSync(process.argv[2] ?? "", "utf8"));
  for (const [output, who] of lines((path) => file(path).inputs, packages, sites, named)) {
    const [path = "", name = ""] = output.split("^");
    console.log(`${file(path).outputs.get(name)} ${output} ${who.join(",")}`);
  }
}
