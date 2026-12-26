// inventory.ts and stock.json stand beside this program.
import { worth } from "./inventory.ts";
import stock from "./stock.json" with { type: "json" };

for (const { name, count } of stock) console.log(`${name}: ${count}`);
console.log(`All of it is worth ${worth(stock).toFixed(2)}.`);
