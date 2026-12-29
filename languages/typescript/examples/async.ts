// A booking site is busy. Try again, and wait twice as long each time.
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Whatever the task gives, this gives: `T` stands for its type. */
async function patiently<T>(task: () => Promise<T>, tries = 5): Promise<T> {
  for (let tried = 1, wait = 25; ; tried++, wait *= 2) {
    try {
      return await task();
    } catch (error) {
      if (tried === tries) throw error;
      console.log(
        `Try ${tried}: ${error instanceof Error ? error.message : error}, wait ${wait} ms`,
      );
      await sleep(wait);
    }
  }
}

let calls = 0;
async function book(seats: number): Promise<{ seats: string[]; price: number }> {
  await sleep(5);
  if (++calls < 4) throw new Error("busy");
  return { seats: ["12A", "12B", "12C"].slice(0, seats), price: seats * 49 };
}

const { seats, price } = await patiently(() => book(2));
console.log(`Try ${calls}: ${seats.join(" and ")} for ${price} euros`);
