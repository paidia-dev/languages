// Your code: Check runs the exercise's tests on it.
// What does an abbreviation in a chat stand for? Here is the way back.
function abbreviate(phrase) {
  return phrase
    .split(/[ -]/)
    .map((word) => word[0].toUpperCase())
    .join("");
}

console.log(abbreviate("as soon as possible"));
