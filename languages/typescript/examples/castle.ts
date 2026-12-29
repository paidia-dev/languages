// A castle, and the shortest way to its treasure.
type Room = "gate" | "hall" | "kitchen" | "stairs" | "cellar" | "tower" | "treasure";

// Every room has its doors, and every door leads to a room. Take a line
// away, or write "kitchin", and the editor says so before anybody gets lost.
const doors: Record<Room, Room[]> = {
  gate: ["hall"],
  hall: ["gate", "kitchen", "stairs"],
  kitchen: ["hall", "cellar"],
  stairs: ["hall", "tower"],
  cellar: ["kitchen", "treasure"],
  tower: ["stairs"],
  treasure: ["cellar"],
};

function shortest(from: Room, to: Room): Room[] {
  const ways: Room[][] = [[from]];
  const seen = new Set<Room>([from]);
  for (const way of ways) {
    const room = way.at(-1) ?? from;
    if (room === to) return way;
    for (const next of doors[room]) {
      if (!seen.has(next)) ways.push([...way, next]);
      seen.add(next);
    }
  }
  return [];
}

const way = shortest("tower", "treasure");
for (const [step, room] of way.entries()) console.log(`${"  ".repeat(step)}└─ ${room}`);
console.log(`\n${way.length - 1} doors to the ${way.at(-1)}.`);
