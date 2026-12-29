/** What the package uses of Temml, whose own files modules/languages/latex-math.nix fetches and build.ts bundles. */
declare module "temml/temml.js" {
  const temml: {
    version: string;
    /** Throws an error with Temml's `message` and, for most, the `position` of what it means. */
    renderToString(tex: string, options: object): string;
    /** The commands that a text defines. */
    definePreamble(tex: string, options: object): Record<string, unknown>;
  };
  export default temml;
}
declare module "temml/contrib/mhchem/mhchem.js";
declare module "temml/src/symbols.js" {
  const symbols: { math: Record<string, { group: string; replace: string | null }> };
  export default symbols;
}
declare module "temml/src/functions.js" {
  const functions: Record<string, { numArgs: number }>;
  export default functions;
}
declare module "temml/src/macros.js" {
  const macros: Record<string, unknown>;
  export default macros;
}
declare module "temml/src/environments.js" {
  const environments: Record<string, unknown>;
  export default environments;
}
