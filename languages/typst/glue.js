/**
 * The worker's own part of server.js: start the WebAssembly module, give it the package's
 * fonts, then hand it each message and post what it returns. Built after wasm-bindgen's
 * `typst_playground.js`, which defines `wasm_bindgen` (modules/languages/typst.nix).
 * One classic script: Chromium starts no module worker from the frame's `blob:` URL.
 *
 * `fonts/` holds the font files; `fonts.json` says which family answers to which name:
 * `{ "aliases": [[name, family], …] }`.
 */
const ready = (async () => {
  await wasm_bindgen({ module_or_path: fetch("typst_playground_bg.wasm") });
  const worker = new wasm_bindgen.Worker();
  const paths = [...self.playground.files].filter((p) => p.startsWith("fonts/")).sort();
  for (const data of await Promise.all(paths.map((p) => fetch(p).then((r) => r.arrayBuffer())))) {
    worker.add_font(new Uint8Array(data));
  }
  const { aliases } = await fetch("fonts.json").then((r) => r.json());
  for (const [name, family] of aliases) worker.add_alias(name, family);
  return worker;
})();
// The frame holds messages until this settles (the framework's docs/protocol.md §3.1).
self.playground.starting(ready);
self.addEventListener("message", async (event) => {
  if (typeof event.data !== "string") return;
  const worker = await ready;
  const { id, method } = JSON.parse(event.data);
  // Before it computes: the host then knows which run has begun (docs/protocol.md §4.4).
  if (method === "playground/produce") {
    const params = { request: id, items: [] };
    self.postMessage(JSON.stringify({ jsonrpc: "2.0", method: "playground/items", params }));
  }
  const now = new Date();
  worker.set_clock(now.getTime() / 1000, -60 * now.getTimezoneOffset());
  for (const message of worker.handle(event.data)) self.postMessage(message);
});
