// A training diary: each sport counts in its own way.
type Run = { sport: "run"; km: number; minutes: number };
type Swim = { sport: "swim"; lengths: number; pool: 25 | 50 };
type Lift = { sport: "lift"; kilos: number; times: number };
type Training = Run | Swim | Lift;

/** Each case knows its fields. Add a sport to `Training`, and the editor asks for its case. */
function result(training: Training): string {
  switch (training.sport) {
    case "run":
      return `${training.km} km, ${(training.minutes / training.km).toFixed(1)} min per km`;
    case "swim":
      return `${training.lengths * training.pool} m`;
    case "lift":
      return `${training.kilos * training.times} kg in all`;
  }
}

const week: Record<string, Training> = {
  Mon: { sport: "run", km: 8, minutes: 44 },
  Tue: { sport: "swim", lengths: 40, pool: 25 },
  Thu: { sport: "lift", kilos: 60, times: 24 },
  Sat: { sport: "run", km: 14, minutes: 84 },
};

for (const [day, training] of Object.entries(week))
  console.log(day, training.sport.padEnd(5), result(training));

// The filter leaves only runs, and the compiler knows it: each has its kilometres.
const runs = Object.values(week).filter((training) => training.sport === "run");
console.log(`\nThe longest run: ${Math.max(...runs.map((run) => run.km))} km`);
