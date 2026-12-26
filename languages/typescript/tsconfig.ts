/** The files of TypeScript's own server (./server.ts): its tsconfig and the run's environment. */
import { ENVIRONMENT } from "../javascript/environment.ts";

/**
 * The options every document is checked with, as ./tsc.ts gives them to the API: the newest
 * ECMAScript edition, every file a module (`moduleDetection: force`, so documents never share
 * a scope and top-level `await` works), strict, no DOM and no `@types`.
 */
export const TSCONFIG = {
  compilerOptions: {
    target: "es2026",
    lib: ["esnext"],
    module: "esnext",
    moduleDetection: "force",
    strict: true,
    allowImportingTsExtensions: true,
    allowJs: true,
    resolveJsonModule: true,
    isolatedModules: true,
    types: [],
    noEmit: true,
    skipLibCheck: true,
  },
  include: ["**/*"],
};

/** The server's files under `/`. */
export const FILES = {
  "tsconfig.json": JSON.stringify(TSCONFIG),
  "environment.d.ts": ENVIRONMENT,
};
