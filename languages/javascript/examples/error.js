// The weights came as text, as they often do from a form or a file.
const flour = { name: "flour", kilos: 0.75 };
const sugar = { name: "sugar", kilos: "0.2" };

function label({ name, kilos }) {
  // A text has no `toFixed`. `Number(kilos).toFixed(2)` takes both.
  return `${name}: ${kilos.toFixed(2)} kg`;
}

console.log(label(flour));
console.log(label(sugar));
