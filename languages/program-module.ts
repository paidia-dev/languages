/**
 * Compiles a program that the reader's text has become: new bytes on every run.
 *
 * It does so in the worker's own thread. `WebAssembly.compile(bytes)` and
 * `WebAssembly.instantiate(bytes, …)` leave it to the browser's other threads, and in WebKit 27.2
 * their promise now and then never settles (with programs of a megabyte, between the 6th and the
 * 128th): the run stood still until its timeout. Stop has no effect before the compilation ends.
 */
export const programModule = (bytes: Uint8Array): WebAssembly.Module =>
  new WebAssembly.Module(bytes as BufferSource);
