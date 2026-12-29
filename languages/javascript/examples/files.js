// How far is it from city to city? distance.js and cities.json stand beside this program.
import cities from "./cities.json" with { type: "json" };
import { distance } from "./distance.js";

const names = Object.keys(cities);
console.log("km    ", ...names.slice(0, -1).map((name) => name.padStart(6)));

for (const [row, from] of names.entries()) {
  if (row === 0) continue;
  const ways = names.slice(0, row).map((to) => distance(cities[from], cities[to]));
  // Rounded to hundreds: a city is larger than the point that stands for it here.
  console.log(from.padEnd(6), ...ways.map((km) => String(Math.round(km / 100) * 100).padStart(6)));
}
