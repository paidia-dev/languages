function divide(a, b) {
  if (b === 0) throw new RangeError("division by zero");
  return a / b;
}

console.log(divide(6, 3));
console.log(divide(1, 0));
