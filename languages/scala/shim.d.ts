/**
 * The part of the fork's browser bundle (scala3-on-wasm's `compiler/browser-ide`, Apache-2.0)
 * that the Scala workers import: its in-memory file system, which the compiler reads and writes.
 * The build points the name at the bundle's `memory-fs.js` (./build.ts), so it is not an npm
 * dependency of this repository.
 */
declare module "scala3-compiler-sjs-browser/memory-fs.js" {
  /** A file system the fork's worker takes as `fs`; `hostFS` is what its compiler reads. */
  export function createMemoryFileSystem(): { hostFS: object };
}
