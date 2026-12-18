/**
 * The documents of the TypeScript package's API worker (./lsp.ts) in TypeScript 7 (./tsc.ts): each
 * document a file of the reactor's memory, all of them and the run's environment the roots of
 * one program, checked with `COMPILER_OPTIONS`. A change writes the file and moves to a new
 * snapshot of the API, which reuses what the change left valid; the old snapshot is released.
 */
import type { SourceFile } from "typescript-7/ast";
import type { Project, Snapshot } from "typescript-7/sync";
import { COMPILER_OPTIONS, type Compiler, ENVIRONMENT_FILE } from "./tsc.ts";

/** A file name for a document: its path, with an extension TypeScript reads as TypeScript. */
export function fileName(uri: string): string {
  const path = decodeURIComponent(new URL(uri).pathname);
  return /\.[cm]?ts$/.test(path) ? path : `${path}.ts`;
}

export class Workspace {
  readonly #compiler: Compiler;
  readonly #texts = new Map<string, string>();
  #snapshot: Snapshot;
  readonly #id;
  #changed = new Set<string>();
  #added = false;

  constructor(compiler: Compiler) {
    this.#compiler = compiler;
    const snapshot = compiler.api.createSnapshot({
      createPrograms: [{ rootFiles: [ENVIRONMENT_FILE], compilerOptions: COMPILER_OPTIONS }],
    });
    const [program] = snapshot.operation.createdPrograms;
    this.#snapshot = snapshot;
    this.#id = program.id;
  }

  /** Makes the program see `text` as the document at `uri`; its file name. */
  open(uri: string, text: string): string {
    const name = fileName(uri);
    const known = this.#texts.get(name);
    if (known === text) return name;
    if (known === undefined) this.#added = true;
    this.#texts.set(name, text);
    this.#compiler.transport.setFile(name, text);
    this.#changed.add(name);
    return name;
  }

  /** The text of a document `open` has seen. */
  text(name: string): string | undefined {
    return this.#texts.get(name);
  }

  /** The project as of the last `open`. */
  project(): Project {
    if (this.#changed.size > 0) {
      const next = this.#snapshot.update({
        fileNotifications: { changed: [...this.#changed] },
        ...(this.#added
          ? {
              reconfigurePrograms: [
                {
                  id: this.#id,
                  rootFiles: [ENVIRONMENT_FILE, ...this.#texts.keys()],
                  compilerOptions: COMPILER_OPTIONS,
                },
              ],
            }
          : {}),
        ensurePrograms: true,
      });
      this.#snapshot.dispose();
      this.#snapshot = next;
      this.#changed = new Set();
      this.#added = false;
    }
    const project = this.#snapshot.getProject(this.#id);
    if (project === undefined) throw new Error("the program is gone from the snapshot");
    return project;
  }

  /** The parsed document. */
  sourceFile(name: string): SourceFile {
    const file = this.project().program.getSourceFile(name);
    if (file === undefined) throw new Error(`${name} is not in the program`);
    return file;
  }
}
