/** The name that was meant, among those there are: a letter wrong, missing, doubled or swapped. */

/** How many such mistakes lie between two words; `limit + 1` for more than `limit`. */
function mistakes(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      let least = Math.min((last[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (last[j - 1] ?? 0) + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        least = Math.min(least, (before[j - 2] ?? 0) + 1);
      row.push(least);
    }
    before = last;
    last = row;
  }
  return last[b.length] ?? 0;
}

export function similar(word: string, names: Iterable<string>): string | undefined {
  const name = word.toLowerCase();
  let limit = name.length < 3 ? 0 : name.length < 6 ? 1 : 2;
  let best: string | undefined;
  for (const other of names) {
    const n = mistakes(name, other.toLowerCase(), limit);
    if (n > limit || n === 0 || (best && n === limit)) continue;
    best = other;
    limit = n;
  }
  return best;
}
