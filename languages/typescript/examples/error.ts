const airports = new Map([
  ["LIS", "Lisbon"],
  ["NRT", "Tokyo"],
  ["YYZ", "Toronto"],
]);

function city(code: string): string {
  // `as string` promises the compiler that the code is in the list. Nobody checks it.
  // `airports.get(code) ?? code` would show the code of an airport that is not.
  const name = airports.get(code) as string;
  return name.toUpperCase();
}

console.log(`${city("LIS")} to ${city("YYZ")}`);
console.log(`${city("LIS")} to ${city("NRX")}`);
