/** The answers of a language server that is not ours, as the protocol has them. */
import type { Requests } from "@paidia/worker";

/** What the page takes as the answer to a question of its editor, by the name of LSP's method. */
export type Answer<M extends keyof Requests> = Awaited<ReturnType<NonNullable<Requests[M]>>>;

/** An answer without the members that are `null`: some servers write it for each one they leave out. */
export function withoutNulls<T>(answer: T): T {
  if (Array.isArray(answer)) return answer.map(withoutNulls) as T;
  if (typeof answer !== "object" || answer === null) return answer;
  return Object.fromEntries(
    Object.entries(answer)
      .filter(([, value]) => value !== null)
      .map(([name, value]) => [name, withoutNulls(value)]),
  ) as T;
}
