/**
 * What the language services of the JavaScript and TypeScript packages know of the run
 * worker's global scope besides ECMAScript: the console, timers, workers and input the `run` output
 * provides (./execute.ts), and nothing of the DOM. The program does not run in a page.
 */
export const ENVIRONMENT = `
interface Console {
  /** Prints to the output. */
  log(...data: any[]): void;
  info(...data: any[]): void;
  debug(...data: any[]): void;
  /** Prints to the error stream. */
  warn(...data: any[]): void;
  error(...data: any[]): void;
  trace(...data: any[]): void;
  dir(item?: any): void;
  /** Shows a table: a row for each element or property. \`columns\` names those to show. */
  table(data?: any, columns?: readonly string[]): void;
  assert(condition?: boolean, ...data: any[]): void;
  group(...label: any[]): void;
  groupCollapsed(...label: any[]): void;
  groupEnd(): void;
}
declare var console: Console;

/** Calls \`handler\` after \`timeout\` milliseconds. The run waits for it. */
declare function setTimeout(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): number;
declare function clearTimeout(id: number | undefined): void;
/** Calls \`handler\` every \`timeout\` milliseconds, until the run ends. */
declare function setInterval(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): number;
declare function clearInterval(id: number | undefined): void;
/** Prints \`message\`, and gives the next line of the input: null after the last, \`usual\` for an empty one. */
declare function prompt(message?: any, usual?: string): string | null;
/** Prints \`message\`. */
declare function alert(message?: any): void;
/** The arguments, from \`process.argv[2]\` on. Nothing else of Node.js's is here. */
declare var process: { readonly argv: string[]; readonly env: Record<string, string | undefined> };
declare function queueMicrotask(callback: () => void): void;
declare function structuredClone<T>(value: T): T;
declare var performance: { now(): number };

interface Blob {
  readonly size: number;
  readonly type: string;
  text(): Promise<string>;
}
declare var Blob: {
  prototype: Blob;
  new (parts?: (string | Blob | ArrayBuffer | ArrayBufferView)[], options?: { type?: string }): Blob;
};

interface URL {
  readonly href: string;
  toString(): string;
}
declare var URL: {
  prototype: URL;
  new (url: string | URL, base?: string | URL): URL;
  /** A blob: URL for \`blob\`, which \`new Worker\` starts. */
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
};

interface MessageEvent<T = any> {
  readonly data: T;
}
interface ErrorEvent {
  readonly message: string;
  readonly error: any;
  preventDefault(): void;
}
interface WorkerEventMap {
  message: MessageEvent;
  messageerror: MessageEvent;
  error: ErrorEvent;
}

/**
 * A worker the program started: a classic script, from a blob: URL. Its console prints to
 * the output. The run waits for it until it ends: \`terminate()\` here, or \`close()\` in it.
 */
interface Worker {
  postMessage(message: any, transfer?: ArrayBuffer[]): void;
  /** Ends the worker at once. */
  terminate(): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  addEventListener<K extends keyof WorkerEventMap>(type: K, listener: (event: WorkerEventMap[K]) => void): void;
  removeEventListener<K extends keyof WorkerEventMap>(type: K, listener: (event: WorkerEventMap[K]) => void): void;
}
declare var Worker: {
  prototype: Worker;
  /** Starts a classic worker from \`url\`, a blob: URL: \`URL.createObjectURL(new Blob([source]))\`. */
  new (url: string | URL, options?: { name?: string; type?: "classic" }): Worker;
};
`;
