// Your code: Check runs the exercise's tests on it.
function total(numbers) {
  let result = 0;
  for (const number of numbers) result += number;
  return result;
}

console.log(total([1, 2, 3]));
