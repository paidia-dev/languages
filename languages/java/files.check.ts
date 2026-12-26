/**
 * Checks what a Java program makes of the files beside it (docs/plan.md L91), at a run, in a page's
 * tests and in the editor. Run by the `java-files` check:
 *
 *   node languages/java/files.check.ts <package-dir>
 */
import { checkFiles } from "../files.check.ts";

const answer = {
  name: "Answer.java",
  text: "class Answer {\n    static int of(int n) { return n * 2; }\n}\n",
};
const asks = "void main() {\n    IO.println(Answer.of(21));\n}\n";
const reads = `void main() throws IOException {
    IO.println(java.nio.file.Files.readString(java.nio.file.Path.of("data/a.txt")));
}
`;

await checkFiles(process.argv[2], ".java", [
  {
    name: "a method of a file's class",
    code: asks,
    files: [answer],
    runs: "ok\n42",
    marks: "",
  },
  {
    name: "without the file",
    code: asks,
    files: [],
    runs: /^error\nat 2:16 cannot find symbol\n +symbol: +variable Answer/,
    marks: /^at 2:16 cannot find symbol\n +symbol: +variable Answer/,
  },
  {
    name: "a class of a package in a directory, for a public class that names the document",
    code: `import shapes.Square;

public class Demo {
    public static void main(String[] args) { System.out.println(new Square(3).area()); }
}
`,
    files: [
      {
        name: "shapes/Square.java",
        text: "package shapes;\n\npublic record Square(int side) {\n    public int area() { return side * side; }\n}\n",
      },
    ],
    runs: "ok\n9",
    marks: "",
  },
  {
    name: "a text that the program opens",
    code: reads,
    files: [{ name: "data/a.txt", text: "é😀" }],
    runs: "ok\né😀",
    marks: "",
  },
  {
    name: "the next program has no text of the last",
    code: reads,
    files: [],
    runs: /^error\nat 2:5 java\.\S*(?:NoSuchFile|FileNotFound|IO)Exception/,
  },
  {
    name: "an error in a file",
    code: `// Answer\n${asks}`,
    files: [{ ...answer, text: answer.text.replace("n * 2", '"a"') }],
    runs: "error\nat 3:16 Answer.java:2: incompatible types: String cannot be converted to int",
    marks: "at 3:16 Answer.java:2: incompatible types: String cannot be converted to int",
  },
  {
    name: "an exception that a file throws",
    code: asks,
    files: [{ ...answer, text: answer.text.replace("n * 2", "n / 0") }],
    runs: "error\nat 2:5 Answer.java:2: java.lang.ArithmeticException: / by zero",
    marks: "",
  },
  {
    name: "a page's tests of a class with a file, and with a text",
    code: `class Twice {
    static int of(int n) { return Answer.of(Answer.of(n)); }
}
`,
    files: [answer, { name: "a.txt", text: "4" }],
    tests: `import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.*;
@Test void twice() throws java.io.IOException {
    assertEquals(java.nio.file.Files.readString(java.nio.file.Path.of("a.txt")), "" + Twice.of(1));
}
`,
    runs: "ok\nok twice",
  },
]);
