/**
 * What the adapters in front of a language server that is not ours share: the messages between the page
 * and the worker (`playground/…`) that such a server knows nothing of.
 */
import { ErrorCodes } from "@paidia/protocol";

/**
 * Whether `message` is one of the framework's own, which stays in the worker: the server would log it,
 * or end at it. A request among them that the adapter does not answer itself gets an error through `send`.
 */
export function staysHere(
  message: { id?: unknown; method?: unknown },
  send: (message: Record<string, unknown>) => void,
): boolean {
  const { id, method } = message;
  if (typeof method !== "string" || !method.startsWith("playground/")) return false;
  if (id !== undefined)
    send({
      jsonrpc: "2.0",
      id,
      error: { code: ErrorCodes.MethodNotFound, message: `Unhandled method ${method}` },
    });
  return true;
}
