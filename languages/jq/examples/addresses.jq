# Where does this file hold e-mail addresses? `paths` goes through every
# value, however deep, so it need not know how the file is built.
{ course: "First aid",
  teacher: { name: "Ines", contact: { mail: "ines@example.org" } },
  students: [
    { name: "Tom", note: "vegetarian" },
    { name: "Yuki", note: "write to yuki@example.net before May" } ],
  rooms: { "2b": { key: "ask porter@example.org" } } }

| def address: "[\\w.+-]+@[\\w-]+([.][\\w-]+)+";

  [ paths(type == "string" and test(address)) as $place
    | { ($place | map(tostring) | join(" → ")):
          getpath($place) | match(address).string } ]
| add
