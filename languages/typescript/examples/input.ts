// Can viewers read a subtitle in time? Each line of the input is
// its seconds and its text. `prompt` gives the next one, and null after the last.
// An argument sets how many characters a second are too many.
const [limit = "17"] = process.argv.slice(2);

const parse = (line: string): [seconds: number, text: string] => {
  const [seconds = "", ...words] = line.split(" ");
  return [Number(seconds), words.join(" ")];
};

for (let line = prompt(); line !== null; line = prompt()) {
  const [seconds, text] = parse(line);
  const speed = text.length / seconds;
  const mark = speed > Number(limit) ? "too fast" : "fine";
  console.log(`${speed.toFixed(0).padStart(3)} a second, ${mark}: ${text}`);
}
