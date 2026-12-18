const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function score(name: string): Promise<number> {
  await sleep(10);
  return name.length * 7;
}

const names = ["ada", "grace", "linus"];
const scores = await Promise.all(names.map((name) => score(name)));
for (const [i, name] of names.entries()) console.log(`${name}: ${scores[i]}`);
console.log(
  "total",
  scores.reduce((sum, s) => sum + s, 0),
);
