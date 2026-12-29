// When can friends around the world talk? █ is awake, · is asleep.
const zones = ["America/Lima", "Africa/Lagos", "Asia/Kolkata", "Asia/Tokyo"];
const hours = [...Array(24).keys()];

function awake(timeZone, hour) {
  const clock = new Intl.DateTimeFormat("en", { timeZone, hour: "numeric", hourCycle: "h23" });
  const there = Number(clock.format(Date.UTC(2027, 0, 15, hour)));
  return there >= 7 && there < 23;
}

console.log("UTC     0     6     12    18");
for (const zone of zones) {
  const city = zone.split("/")[1];
  console.log(city.padEnd(7), hours.map((hour) => (awake(zone, hour) ? "█" : "·")).join(""));
}

const good = hours.filter((hour) => zones.every((zone) => awake(zone, hour)));
console.log(
  good.length ? `\nCall at ${good.join(" or ")} o'clock UTC.` : "\nSomebody always sleeps.",
);
