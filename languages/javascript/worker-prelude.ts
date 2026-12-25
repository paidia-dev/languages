/**
 * What a worker the program starts runs before the program's own script (./execute.ts): its
 * console prints to the run's output, as the run worker's does, and `close()` tells the run
 * that it ended. Each line and table goes to the run as a message under `ENVELOPE`, which the run takes
 * before the program's listeners see it. Bundled alone into `worker-prelude.js` (./build.ts).
 */
import { captureConsole, ENVELOPE, type Envelope } from "./console.ts";

const scope = globalThis as unknown as {
  postMessage(message: Envelope): void;
  close(): void;
};
const post = scope.postMessage.bind(scope);
captureConsole({
  print: (stream, text) => post({ [ENVELOPE]: { stream, text } }),
  table: (table) => post({ [ENVELOPE]: { table } }),
});
const close = scope.close.bind(scope);
scope.close = () => {
  post({ [ENVELOPE]: { closed: true } });
  close();
};
