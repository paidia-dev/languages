// Who sits where at the wedding? tables.ts and guests.json stand beside this program.
import guests from "./guests.json" with { type: "json" };
import { seat } from "./tables.ts";

const chairs = 3;
for (const [n, table] of seat(guests, chairs).entries()) {
  const names = table.map((guest) => guest.name).join(", ");
  console.log(`Table ${n + 1}  ${"●".repeat(table.length).padEnd(chairs, "○")}  ${names}`);
}
