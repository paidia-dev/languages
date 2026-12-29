// A story with your words. `prompt` gives the next line of the input, and null after the last.
// The arguments are in `process.argv`, after two names, as in Node.js.
const [title = "The Holiday"] = process.argv.slice(2);

const ask = (what, otherwise) => prompt(`${what}?`) || otherwise;
const animal = ask("An animal", "dog");
const food = ask("Something to eat", "soup");
const place = ask("A place", "the station");
const number = ask("A number", "two");

alert(`
${title.toUpperCase()}

Last summer I took my ${animal} to ${place}.
We had packed ${number} suitcases of ${food},
and nothing else. On the first evening
the ${animal} ate all the ${food}, looked at me
and said: "Next year, ${place} without you."`);
