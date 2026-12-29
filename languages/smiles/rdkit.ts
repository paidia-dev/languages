/**
 * RDKit in WebAssembly: `RDKit_minimal.js` and `RDKit_minimal.wasm`, the npm package that the RDKit project
 * builds (modules/languages/smiles.nix), and as much of its interface as the worker uses.
 */

/** A molecule or a pattern, in RDKit's memory until `delete`. */
interface Mol {
  get_json(): string;
  get_smiles(options?: string): string;
  get_descriptors(): string;
  get_inchi(): string;
  get_svg_with_highlights(options: string): string;
  get_substruct_matches(pattern: Mol): string;
  delete(): void;
}

interface Module {
  version(): string;
  /** `null` where RDKit refuses the text; its log says why. */
  get_mol(smiles: string, options?: string): Mol | null;
  get_qmol(smarts: string): Mol | null;
  get_inchikey_for_inchi(inchi: string): string;
  set_log_capture(name: string): { get_buffer(): string; clear_buffer(): void };
}

export interface RDKit {
  version: string;
  /** What `use` makes of a molecule, or RDKit's words on why it is none. `drawn`: each `[H]` is an atom. */
  molecule<T>(smiles: string, use: (mol: Mol) => T, drawn?: boolean): T | { log: string };
  /** The places of a pattern (SMARTS) in a molecule: the atoms and bonds of each. */
  places(mol: Mol, smarts: string): { atoms: number[]; bonds: number[] }[];
  /** RDKit's words on why a text is no pattern. */
  refused(smarts: string): string | undefined;
  /** `Fe` for 26. */
  symbol(number: number): string;
  inchiKey(mol: Mol): string;
}

export async function loadRDKit(): Promise<RDKit> {
  const scope = globalThis as unknown as {
    importScripts(path: string): void;
    initRDKitModule(options: object): Promise<Module>;
  };
  scope.importScripts("RDKit_minimal.js");
  const compiled = await WebAssembly.compileStreaming(fetch("RDKit_minimal.wasm"));
  const module = await new Promise<Module>((resolve, reject) => {
    const instantiateWasm = (
      imports: WebAssembly.Imports,
      success: (instance: WebAssembly.Instance) => void,
    ) => {
      // The loader does not hear of a failure, for instance for want of memory.
      WebAssembly.instantiate(compiled, imports).then(success).catch(reject);
      return {};
    };
    scope.initRDKitModule({ instantiateWasm }).then(resolve, reject);
  });
  const log = module.set_log_capture("rdApp.*");

  /** What `use` makes of it, or what RDKit logged in place of an answer. */
  const using = <T>(make: () => Mol | null, use: (mol: Mol) => T): T | { log: string } => {
    log.clear_buffer();
    const mol = make();
    if (!mol) return { log: log.get_buffer() };
    try {
      return use(mol);
    } finally {
      mol.delete();
    }
  };
  const symbols = new Map<number, string>();
  return {
    version: module.version(),
    molecule: (smiles, use, drawn = false) =>
      using(() => module.get_mol(smiles, JSON.stringify({ removeHs: !drawn })), use),
    places: (mol, smarts) => {
      const found = using(
        () => module.get_qmol(smarts),
        (pattern) => mol.get_substruct_matches(pattern),
      );
      // No place is `{}`.
      const places = typeof found === "string" ? JSON.parse(found) : [];
      return Array.isArray(places) ? places : [];
    },
    refused: (smarts) =>
      using(
        () => module.get_qmol(smarts),
        () => undefined,
      )?.log,
    symbol: (number) => {
      const known =
        symbols.get(number) ??
        using(
          () => module.get_mol(`[#${number}]`),
          (atom) => atom.get_smiles().replace(/[[\]]/g, ""),
        );
      const symbol = typeof known === "string" ? known : "*";
      symbols.set(number, symbol);
      return symbol;
    },
    inchiKey: (mol) => {
      const inchi = mol.get_inchi();
      return inchi && module.get_inchikey_for_inchi(inchi);
    },
  };
}
