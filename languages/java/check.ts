/**
 * The page's tests (`check`, docs/plan.md L67) in the form of JUnit 5: methods with `@Test`, and its
 * assertions, from the few classes of ./junit, written for this package. Where the document is a
 * compact source file (JEP 512) no other file can name its methods: the tests then join it, as more
 * members of its class. The tests are found in the class files that javac made, and a launcher made for
 * them (`testLauncher`) calls each on a new object.
 */
import type { ClassMethod, Listing } from "./bytecode.ts";
import ASSERTIONS from "./junit/Assertions.java?raw";
import BEFORE_EACH from "./junit/BeforeEach.java?raw";
import DISABLED from "./junit/Disabled.java?raw";
import DISPLAY_NAME from "./junit/DisplayName.java?raw";
import EXECUTABLE from "./junit/Executable.java?raw";
import TEST from "./junit/Test.java?raw";
import { ABSTRACT, LAUNCHER, type Launcher, PRIVATE, STATIC, TIME_ZONE } from "./launcher.ts";
import { type JavacDiagnostic, positions, type SourceFile, sources } from "./sources.ts";

/** The tests' file, unless it has a public class. */
export const TESTS = "Tests.java";

const API = "org.junit.jupiter.api";
const JUNIT: SourceFile[] = Object.entries({
  Assertions: ASSERTIONS,
  BeforeEach: BEFORE_EACH,
  Disabled: DISABLED,
  DisplayName: DISPLAY_NAME,
  "function/Executable": EXECUTABLE,
  Test: TEST,
}).map(([name, text]) => ({ path: `${API.replaceAll(".", "/")}/${name}.java`, text }));

/** What to compile, and where the tests are in it. */
export interface Composed {
  files: SourceFile[];
  /** The file with the tests, by its place in `files`. */
  file: number;
  /** The line of that file (from 0) where the tests begin. */
  firstLine: number;
  /** The line of the tests (from 0) of an offset in that file. */
  lineOf(offset: number): number;
}

/** Comments, and what stands between quotes: no code. */
const NO_CODE =
  /\/\/.*|\/\*[\s\S]*?(?:\*\/|$)|"""(?:\\[\s\S]|[\s\S])*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g;
const MODIFIERS =
  /^(?:@[\w.]+(?:\s*\([\s\S]*?\))?\s*|(?:public|private|protected|static|final|abstract|sealed|non-sealed|strictfp)\s+)*/;

/** The declarations a file consists of, without its comments, and where each starts and ends. */
function declarations(text: string): { said: string; start: number; end: number }[] {
  const code = text.replace(NO_CODE, (none) => none.replace(/[^\n]/g, " "));
  const found: { said: string; start: number; end: number }[] = [];
  let depth = 0;
  let from = 0;
  for (const { 0: token, index } of code.matchAll(/[{}();]/g)) {
    if (token === "{" || token === "(") depth++;
    else if (token === "}" || token === ")") depth--;
    if (depth > 0 || token === ")") continue;
    const end = index + 1;
    const said = code.slice(from, end);
    found.push({ said: said.trim(), start: end - said.trimStart().length, end });
    from = end;
  }
  return found;
}

/** Whether a file is a compact source file: a method or a field stands outside of any class. */
export const isCompact = (text: string): boolean =>
  declarations(text).some(
    ({ said }) =>
      !/^(?:;|(?:import|package)\s|(?:class|interface|enum|record|@interface)\s)/.test(
        said.replace(MODIFIERS, ""),
      ),
  );

/**
 * A file as javac takes it: a compact one needs a `main`, which neither a check nor its tests do. It comes
 * after the text, on the last line.
 */
export const withMain = (text: string): string =>
  isCompact(text) && !declarations(text).some(({ said }) => /^[^{=]*\bmain\s*\(/.test(said))
    ? `${text}\nvoid main() {}`
    : text;

/** The document and the tests as the files of one program. */
export function composed(text: string, tests: string): Composed {
  if (!isCompact(text))
    return {
      files: [...sources(text), { path: TESTS, text: withMain(tests) }, ...JUNIT],
      file: 1,
      firstLine: 0,
      lineOf: (offset) => positions(tests)(offset).line,
    };
  // Imports come first in a file: those of the tests go before the document's first line, on it.
  const imports = declarations(tests).filter(({ said }) => /^import\s/.test(said));
  let first = "";
  let rest = tests;
  const moved = imports.map(({ start, end }) => {
    const said = tests.slice(start, end);
    first += said.replace(/\n/g, " ");
    rest = rest.slice(0, start) + said.replace(/[^\n]/g, " ") + rest.slice(end);
    return { until: first.length, start };
  });
  const before = `${first}${text}\n`;
  return {
    files: [...sources(withMain(before + rest)), ...JUNIT],
    file: 0,
    firstLine: before.split("\n").length - 1,
    lineOf: (offset) => {
      const start = moved.find(({ until }) => offset < until)?.start;
      return positions(tests)(start ?? Math.max(0, offset - before.length)).line;
    },
  };
}

/** What javac says of the tests, the program being right without them. */
export function mistakes(
  diagnostics: JavacDiagnostic[],
  files: SourceFile[],
  { file, lineOf }: Composed,
): string {
  return diagnostics
    .filter((d) => d.severity === "error")
    .map((d) =>
      d.fileName === files[file]?.path && d.startPosition >= 0
        ? `line ${lineOf(d.startPosition) + 1}: ${d.message}`
        : d.message,
    )
    .join("\n");
}

/** A method with `@Test`, and how a program makes an object to call it on. */
export interface TestMethod {
  /** What its verdict is called. */
  name: string;
  method: string;
  /** Its class, `pkg.Name` or `pkg.Outer$Inner`. */
  owner: string;
  /** For a class inside another: whether its objects belong to one of the outer class. */
  inner: boolean;
  /** The methods that run before it. */
  before: string[];
}

/** The tests among a program's classes, in the order of their text, or why one cannot run here. */
export function testsIn(
  listings: Listing[],
  path: string,
  firstLine: number,
): TestMethod[] | string {
  const line = ({ line = 0 }: ClassMethod) => line - firstLine;
  const annotated = (methods: ClassMethod[], name: string) =>
    methods.filter((m) => m.annotations.has(`${API}.${name}`) && line(m) >= 0);
  const found: (TestMethod & { line: number })[] = [];
  for (const { name: owner, file, flags, methods } of listings) {
    if (file !== path) continue;
    const before = annotated(methods, "BeforeEach");
    for (const test of annotated(methods, "Test")) {
      const at = `line ${line(test) + 1}: `;
      const refused = [test, ...before].find(
        (m) => m.descriptor !== "()V" || (m.flags & (PRIVATE | STATIC)) !== 0,
      );
      if (refused)
        return `${at}${refused.name}: a test takes nothing and returns nothing, and is not private or static`;
      const made = methods.find(
        (m) =>
          m.name === "<init>" &&
          (m.flags & PRIVATE) === 0 &&
          /^\((?:L[^;]*;)?\)V$/.test(m.descriptor),
      );
      const outer = /^(?:.*\.)?([^.$]+)\$[^$]+$/.test(owner);
      const nullary = made?.descriptor === "()V";
      if (
        !made ||
        (flags & ABSTRACT) !== 0 ||
        (!nullary && !outer) ||
        (owner.includes("$") && !outer)
      )
        return `${at}${test.name}: the class of a test is not abstract, has a constructor that takes nothing, and is at most inside one other`;
      if (test.annotations.has(`${API}.Disabled`)) continue;
      found.push({
        name: test.annotations.get(`${API}.DisplayName`) ?? test.name,
        method: test.name,
        owner,
        inner: !nullary,
        before: before.map((m) => m.name),
        line: line(test),
      });
    }
  }
  return found.sort((a, b) => a.line - b.line).map(({ line: _, ...test }) => test);
}

/** The package and the simple names of a class: `["a.b", "Outer", "Inner"]`. */
function split(name: string): [pkg: string, outer: string, inner?: string] {
  const dot = name.lastIndexOf(".");
  const [outer = "", inner] = name.slice(dot + 1).split("$");
  return [name.slice(0, Math.max(0, dot)), outer, ...(inner === undefined ? [] : [inner])] as [
    string,
    string,
    string?,
  ];
}

/** The comparison that failed (./junit/Assertions.java), as the launcher sees it. */
const UNEQUAL: SourceFile = {
  path: `${API.replaceAll(".", "/")}/Assertions.java`,
  text: `package ${API};
public class Assertions {
  public static class Unequal extends java.lang.AssertionError {
    public java.lang.String expected, actual, said;
  }
}
`,
};

/**
 * The class that runs the tests, from the one its second argument counts. What it reports, on the
 * runtime's own standard error, is as `Report` of ../checks.ts reads it, after the mark that its first
 * argument is; what the program prints goes nowhere.
 */
export function testLauncher(tests: TestMethod[]): Launcher {
  const [pkg] = split(tests[0]?.owner ?? "");
  const header = pkg === "" ? "" : `package ${pkg};\n`;
  // The classes as the launcher sees them (./launcher.ts): their methods' names.
  const classes = new Map<
    string,
    { own: Set<string>; inside: Map<string, [boolean, Set<string>]> }
  >();
  for (const { owner, method, before, inner } of tests) {
    const [, outer, name] = split(owner);
    const known = classes.get(outer) ?? { own: new Set(), inside: new Map() };
    classes.set(outer, known);
    let methods = known.own;
    if (name !== undefined) {
      methods = known.inside.get(name)?.[1] ?? new Set();
      known.inside.set(name, [inner, methods]);
    }
    for (const m of [method, ...before]) methods.add(m);
  }
  const stub = (methods: Set<string>) =>
    [...methods].map((m) => `void ${m}() throws java.lang.Throwable {}`).join(" ");
  const calls = tests.map(({ owner, method, before, inner }, i) => {
    const [, outer, name] = split(owner);
    const made =
      name === undefined
        ? `new ${outer}()`
        : inner
          ? `new ${outer}().new ${name}()`
          : `new ${outer}.${name}()`;
    const all = [...before, method].map((m) => `test.${m}();`).join(" ");
    return `      case ${i} -> { var test = ${made}; ${all} }`;
  });
  return {
    main: pkg === "" ? LAUNCHER : `${pkg}.${LAUNCHER}`,
    path: `${pkg === "" ? "" : `${pkg.replaceAll(".", "/")}/`}${LAUNCHER}.class`,
    assertions: true,
    files: [
      ...[...classes].map(([name, { own, inside }]) => ({
        path: `${name}.java`,
        text: `${header}class ${name} { ${stub(own)} ${[...inside]
          .map(
            ([n, [inner, methods]]) => `${inner ? "" : "static "}class ${n} { ${stub(methods)} }`,
          )
          .join(" ")} }\n`,
      })),
      UNEQUAL,
      {
        path: `${LAUNCHER}.java`,
        text: `${header}class ${LAUNCHER} {
  public static void main(java.lang.String[] args) {
    ${TIME_ZONE()}
    var report = java.lang.System.err;
    java.lang.String[] names = {${tests.map(({ name }) => JSON.stringify(name)).join(", ")}};
    var nowhere = new java.io.PrintStream(new java.io.OutputStream() {
      public void write(int b) {}
    });
    java.lang.System.setOut(nowhere);
    java.lang.System.setErr(nowhere);
    for (int i = java.lang.Integer.parseInt(args[1]); i < ${tests.length}; i++) {
      report.println(args[0] + "begin " + line(names[i]));
      try {
        run(i);
        report.println(args[0] + "ok");
      } catch (java.lang.Throwable thrown) {
        var own = thrown instanceof java.lang.AssertionError && thrown.getMessage() != null;
        var at = new java.lang.StringBuilder();
        for (var t = thrown; t != null; t = t == thrown ? t.getCause() : null)
          for (var frame : t.getStackTrace()) at.append("\\tat ").append(frame).append("\\n");
        report.println(args[0] + "at " + line(at.toString()));
        if (thrown instanceof ${API}.Assertions.Unequal two) {
          report.println(args[0] + "expected " + line(two.expected));
          report.println(args[0] + "got " + line(two.actual));
          report.println(args[0] + "failed " + line(two.said));
        } else report.println(args[0] + "failed " + line(own ? thrown.getMessage() : thrown.toString()));
      }
    }
    report.println(args[0] + "end");
  }

  static java.lang.String line(java.lang.String text) {
    return text.replace("\\\\", "\\\\\\\\").replace("\\n", "\\\\n");
  }

  static void run(int index) throws java.lang.Throwable {
    switch (index) {
${calls.join("\n")}
    }
  }
}
`,
      },
    ],
  };
}
