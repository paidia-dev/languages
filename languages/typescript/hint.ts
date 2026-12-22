/**
 * What there is to import (docs/plan.md L61), said after TypeScript's own "Cannot find module …",
 * in either variant of the language worker.
 */
import type { Endpoint } from "@paidia/worker";

/** TypeScript's code of that error. */
const NO_MODULE = 2307;

interface Diagnostic {
  code?: unknown;
  message: string;
}

/** The diagnostic, with `hint` after its message if it is about a module that is not there. */
export const withHint = <T extends Diagnostic>(diagnostic: T, hint: string): T =>
  diagnostic.code === NO_MODULE
    ? { ...diagnostic, message: `${diagnostic.message}\n${hint}` }
    : diagnostic;

/** The host as a server's adapter writes to it, with `hint` in the diagnostics that pass. */
export const hinting = (host: Endpoint, hint: string): Endpoint => ({
  listen: (handler) => host.listen(handler),
  post: (message) => {
    if (!message.includes(`${NO_MODULE}`)) return host.post(message);
    const sent = JSON.parse(message) as {
      method?: string;
      params?: { diagnostics?: Diagnostic[] };
    };
    const diagnostics = sent.params?.diagnostics;
    if (sent.method !== "textDocument/publishDiagnostics" || !diagnostics)
      return host.post(message);
    const params = { ...sent.params, diagnostics: diagnostics.map((d) => withHint(d, hint)) };
    host.post(JSON.stringify({ ...sent, params }));
  },
});
