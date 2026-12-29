/**
 * What the package uses of inkjs: the compiler of ink, the tree that it parses a story into, and the engine
 * that plays it. modules/languages/ink.nix fetches the library, and build.ts bundles it.
 */
declare module "inkjs/full" {
  /** A place in the text, counted from 1. */
  export interface Place {
    /** Of an included file; null in the story itself. */
    fileName: string | null;
    startLineNumber: number;
    startCharacterNumber: number;
    endLineNumber: number;
    endCharacterNumber: number;
  }
  interface Identifier {
    name: string;
    debugMetadata: Place | null;
  }
  /** A node of the parsed story. The members after `identifier` are those of some kinds alone. */
  export interface Parsed {
    /** `Knot`, `Stitch`, `Function`, `Divert`, `Choice`, `Text`, `VAR` and others. */
    typeName: string;
    content: Parsed[];
    parent: Parsed | null;
    /** Its own place, or that of what it is in. */
    debugMetadata: Place | null;
    hasOwnDebugMetadata: boolean;
    identifier?: Identifier | null;
    /** Of a divert: where it goes, once the story is compiled. */
    target?: { toString(): string } | null;
    targetContent?: Parsed | null;
    isFunctionCall?: boolean;
    /** Of a flow: the variables that it declares. */
    variableDeclarations?: Map<string, Parsed>;
    /** Of a reference to a variable. */
    name?: string | null;
  }
  export interface Stats {
    words: number;
    /** With the functions. */
    knots: number;
    functions: number;
    stitches: number;
    choices: number;
  }
  export interface Choice {
    text: string;
  }
  export class Story {
    canContinue: boolean;
    asyncContinueComplete: boolean;
    currentText: string | null;
    currentTags: string[] | null;
    currentChoices: Choice[];
    /** Without it a mistake of the running story throws. */
    onError: ((message: string, type: number) => void) | null;
    /** `$` gives a variable's value: a number, a text, a truth value, a list or the path of a divert. */
    variablesState: { $(name: string): unknown };
    state: { storySeed: number; outputStream: { value?: unknown; debugMetadata: Place | null }[] };
    ResetState(): void;
    /** Goes on to the end of the line, or for so many milliseconds. */
    ContinueAsync(milliseconds: number): void;
    /** Throws where there is no such choice. */
    ChooseChoiceIndex(index: number): void;
  }
  export class CompilerOptions {
    constructor(
      sourceFilename: string | null,
      pluginNames: string[],
      countAllVisits: boolean,
      /** `type`: 0 for a note of the author's, 1 for a warning, 2 for an error. */
      errorHandler: (message: string, type: 0 | 1 | 2) => void,
      fileHandler: {
        ResolveInkFilename(name: string): string;
        LoadInkFileContents(name: string): string;
      },
    );
  }
  export class Compiler {
    constructor(text: string, options: CompilerOptions);
    /** Throws after an error. */
    Compile(): Story;
    /** Throws where nothing was parsed. */
    parsedStory: Parsed;
    GenerateStats(): Stats | null;
  }
}
