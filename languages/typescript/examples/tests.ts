// Your code: Check runs the exercise's tests on it.
function total(numbers: number[]): number {
  let result = 0;
  for (const number of numbers) result += number;
  return result;
}

console.log(total([1, 2, 3]));
