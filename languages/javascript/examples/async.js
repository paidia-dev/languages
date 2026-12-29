// Three taxis are asked at once. The first one that says yes comes.
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function ask({ name, answersAfter, free }) {
  await sleep(answersAfter);
  console.log(`${answersAfter} ms: ${name} says ${free ? "yes" : "no"}`);
  if (!free) throw new Error(`${name} is busy`);
  return name;
}

const taxis = [
  { name: "Swift", answersAfter: 120, free: true },
  { name: "Comet", answersAfter: 40, free: false },
  { name: "Tulip", answersAfter: 80, free: true },
];

try {
  // `Promise.any` passes over each no. It fails only if all of them say no.
  const taxi = await Promise.any(taxis.map(ask));
  console.log(`${taxi} is on its way.`);
} catch (error) {
  console.log("Take the bus:", error.errors.map((e) => e.message).join(", "));
}
