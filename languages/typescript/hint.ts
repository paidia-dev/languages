/**
 * What there is to import (docs/plan.md L61), or why a file beside the code is not imported, said after
 * TypeScript's own "Cannot find module …".
 */
import type { TextDocument } from "@paidia/worker";
import { nothingAt } from "../javascript/files.ts";

/** TypeScript's codes of that error: of a module that something is taken from, and of one that only runs. */
const NO_MODULE: readonly unknown[] = [2307, 2882];

/** The diagnostic; one about a module that is not there also with what is, `available` from the site. */
export const withHint = <T extends { code?: unknown; message: string }>(
  diagnostic: T,
  available: string,
  files: TextDocument["files"],
): T => {
  if (!NO_MODULE.includes(diagnostic.code)) return diagnostic;
  const specifier = /'([^']*)'/.exec(diagnostic.message)?.[1] ?? "";
  const why = nothingAt(specifier, available, files, ".ts");
  return { ...diagnostic, message: `${diagnostic.message}\n${why}` };
};
