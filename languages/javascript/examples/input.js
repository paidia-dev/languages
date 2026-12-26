// `prompt` gives the next line of the input, and null after the last.
// The arguments are in `process.argv`, after two names, as in Node.js.
const [greeting = "Hello"] = process.argv.slice(2);

let name = prompt("Who is there?");
while (name !== null) {
  alert(`${greeting}, ${name}!`);
  name = prompt("Who is there?");
}
