/**
 * The documents of the TypeScript package's API worker (./lsp.ts) in TypeScript 7 (./tsc.ts): each
 * document a file of the reactor's memory, with the files beside it in its directory, all of them and the run's environment the roots of
 * one program, checked with `COMPILER_OPTIONS`. A change writes the file and moves to a new
 * snapshot of the API, which reuses what the change left valid; the old snapshot is released.
 */
import type { SourceFile } from "typescript-7/ast";
import type { Project, Snapshot } from "typescript-7/sync";
import type { Diagnostic, TextDocument } from "@paidia/worker";
import { inFile } from "../beside.ts";
import { importing } from "../javascript/files.ts";
import { isError } from "../javascript/language.ts";
import { COMPILER_OPTIONS, type Compiler, ENVIRONMENT_FILE, toDiagnostic } from "./tsc.ts";

/** What the program is told of a document. */
export type Opened = Pick<TextDocument, "uri" | "text" | "files">;

/** The files beside the code that can have a mistake. */
const SCRIPT = /\.m?[jt]s$/;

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
  readonly #changed = new Set<string>();
  readonly #created = new Set<string>();
  readonly #deleted = new Set<string>();
  /** Whether the program's roots are the files there are. */
  #rooted = true;
  /** The files beside each document, by the document's file name: their paths and names. */
  readonly #beside = new Map<string, Map<string, string>>();

  constructor(compiler: Compiler) {
    this.#compiler = compiler;
    const snapshot = compiler.api.createSnapshot({
      createPrograms: [{ rootFiles: [ENVIRONMENT_FILE], compilerOptions: COMPILER_OPTIONS }],
    });
    const [program] = snapshot.operation.createdPrograms;
    this.#snapshot = snapshot;
    this.#id = program.id;
  }

  /** Makes the program see the document and the files beside it; the document's file name. */
  open({ uri, text, files }: Opened): string {
    const name = fileName(uri);
    const directory = name.slice(0, name.lastIndexOf("/") + 1);
    const now = new Map(files.map((file) => [`${directory}${file.name}`, file.name]));
    now.delete(name);
    for (const path of this.#beside.get(name)?.keys() ?? []) if (!now.has(path)) this.#remove(path);
    this.#beside.set(name, now);
    for (const file of files)
      if (now.has(`${directory}${file.name}`)) this.#put(`${directory}${file.name}`, file.text);
    this.#put(name, text);
    return name;
  }

  #put(name: string, text: string) {
    const known = this.#texts.get(name);
    if (known === text) return;
    this.#texts.set(name, text);
    this.#compiler.transport.setFile(name, text);
    if (known === undefined) {
      this.#rooted = false;
      this.#deleted.delete(name);
      this.#created.add(name);
    } else this.#changed.add(name);
  }

  #remove(name: string) {
    this.#texts.delete(name);
    this.#compiler.transport.removeFile(name);
    this.#rooted = false;
    this.#created.delete(name);
    this.#changed.delete(name);
    this.#deleted.add(name);
  }

  /** What is wrong in the files beside the document `open` was last given, each told where it is imported. */
  inFiles(document: TextDocument): Diagnostic[] {
    const { program } = this.project();
    return [...(this.#beside.get(fileName(document.uri)) ?? [])].flatMap(([path, name]) => {
      if (!SCRIPT.test(name)) return [];
      const wrong = [
        ...program.getSyntacticDiagnostics(path),
        ...program.getSemanticDiagnostics(path),
      ]
        .map(toDiagnostic)
        .filter(isError)
        .map(({ range, message }) => ({ line: range.start.line + 1, message }));
      return wrong.length === 0 ? [] : [inFile(document, name, importing(name), wrong, "ts")];
    });
  }

  /** The text of a document `open` has seen. */
  text(name: string): string | undefined {
    return this.#texts.get(name);
  }

  /** The project as of the last `open`. */
  project(): Project {
    const told = [this.#changed, this.#created, this.#deleted] as const;
    if (told.some((names) => names.size > 0)) {
      const [changed, created, deleted] = told.map((names) => [...names]);
      const next = this.#snapshot.update({
        fileNotifications: { changed, created, deleted },
        ...(this.#rooted
          ? {}
          : {
              reconfigurePrograms: [
                {
                  id: this.#id,
                  rootFiles: [
                    ENVIRONMENT_FILE,
                    ...[...this.#texts.keys()].filter((name) => !name.endsWith(".json")),
                  ],
                  compilerOptions: COMPILER_OPTIONS,
                },
              ],
            }),
        ensurePrograms: true,
      });
      this.#snapshot.dispose();
      this.#snapshot = next;
      for (const names of told) names.clear();
      this.#rooted = true;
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
