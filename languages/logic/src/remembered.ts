/**
 * The last answer of a computation, by a key: the outputs Run produces for
 * one cell (its verdict, proof and countermodel, the framework's docs/plan.md D56) share one
 * search. A computation that throws keeps nothing.
 */
export function remembered<A extends unknown[], T>(
  key: (...args: A) => string,
  compute: (...args: A) => T,
): (...args: A) => T {
  let last: { key: string; value: T } | undefined;
  return (...args) => {
    const k = key(...args);
    if (last?.key !== k) last = { key: k, value: compute(...args) };
    return last.value;
  };
}
