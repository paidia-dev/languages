// Your code: Check runs the exercise's tests on it.
// A ride costs 2.80 euros, and a ticket for the whole day 8.40.
function cheapest(rides: number): number {
  const single = 2.8;
  const day = 8.4;
  return Math.min(rides * single, day);
}

console.log(cheapest(2));
