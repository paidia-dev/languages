interface Step {
  what: string;
  minutes: number;
}

// The minutes are numbers: the editor marks the one that is a text. Run does not look at types.
const bread: Step[] = [
  { what: "knead", minutes: 10 },
  { what: "rise", minutes: 90 },
  { what: "bake", minutes: "45" },
];

let total = 0;
for (const step of bread) total += step.minutes;

// So this is not 145: a number and a text are joined, and dinner is a week late.
console.log(`The bread is ready in ${total} minutes.`);
