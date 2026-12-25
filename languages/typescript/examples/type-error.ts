interface Item {
  name: string;
  price: number;
}

// A price is a number: the editor marks the one that is a text. Run does not look at types.
const basket: Item[] = [
  { name: "tea", price: 3 },
  { name: "bread", price: "4" },
];

let total = 0;
for (const item of basket) total += item.price;

// So this is not 7: a number and a text are joined.
console.log("total:", total);
