/**
 * What the language services of the JavaScript and TypeScript packages know of the run
 * worker's global scope besides ECMAScript: the console and timers the `run` output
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
  table(data?: any): void;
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
declare function queueMicrotask(callback: () => void): void;
declare function structuredClone<T>(value: T): T;
declare var performance: { now(): number };

`;
