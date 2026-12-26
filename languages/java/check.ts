/**
 * The page's tests (`check`, docs/plan.md L67) in the form of JUnit 5: methods with `@Test`, and its
 * assertions, from the few classes of ./junit, written for this package. Where the document is a
 * compact source file (JEP 512) no other file can name its methods: the tests then join it, as more
 * members of its class. The tests are found in the class files that javac made, and a launcher made for
 * them (`testLauncher`) calls each on a new object. A test that javac refuses, for an assertion that
 * ./junit does not have for one, fails alone: the others run without it (`withoutRefused`).
 */
import type { TextDocument } from "@paidia/worker";
import type { ClassMethod, Listing } from "./bytecode.ts";
import AFTER_ALL from "./junit/AfterAll.java?raw";
import AFTER_EACH from "./junit/AfterEach.java?raw";
import ASSERTIONS from "./junit/Assertions.java?raw";
import BEFORE_ALL from "./junit/BeforeAll.java?raw";
import BEFORE_EACH from "./junit/BeforeEach.java?raw";
import DISABLED from "./junit/Disabled.java?raw";
import DISPLAY_NAME from "./junit/DisplayName.java?raw";
import EXECUTABLE from "./junit/Executable.java?raw";
import NESTED from "./junit/Nested.java?raw";
import TEST from "./junit/Test.java?raw";
import THROWING_SUPPLIER from "./junit/ThrowingSupplier.java?raw";
import {
  ABSTRACT,
  FILES,
  LAUNCHER,
  type Launcher,
  PRIVATE,
  STATIC,
  TIME_ZONE,
} from "./launcher.ts";
import {
  declarations,
  explained,
  isCompact,
  isWhole,
  type JavacDiagnostic,
  NO_CODE,
  positions,
  type SourceFile,
  sources,
} from "./sources.ts";

/** The tests' file, unless it has a public class. */
export const TESTS = "Tests.java";

const API = "org.junit.jupiter.api";
const JUNIT: SourceFile[] = Object.entries({
  AfterAll: AFTER_ALL,
  AfterEach: AFTER_EACH,
  Assertions: ASSERTIONS,
  BeforeAll: BEFORE_ALL,
  BeforeEach: BEFORE_EACH,
  Disabled: DISABLED,
  DisplayName: DISPLAY_NAME,
  "function/Executable": EXECUTABLE,
  "function/ThrowingSupplier": THROWING_SUPPLIER,
  Nested: NESTED,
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

/**
 * A file as javac takes it: a compact one needs a `main`, which neither a check nor its tests do. It comes
 * after the text, on the last line, unless the text ends in the middle of a declaration, which it would complete.
 */
export const withMain = (text: string): string =>
  isCompact(text) &&
  isWhole(text) &&
  !declarations(text).some(({ said }) => /^[^{=]*\bmain\s*\(/.test(said))
    ? `${text}\nvoid main() {}`
    : text;

/** The document and the tests as the files of one program. */
export function composed(
  text: string,
  tests: string,
  beside: TextDocument["files"] = [],
): Composed {
  const [main, ...others] = sources(text, beside);
  if (!isCompact(text))
    return {
      files: [main as SourceFile, { path: TESTS, text: withMain(tests) }, ...JUNIT, ...others],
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
    files: [...sources(withMain(before + rest)), ...JUNIT, ...others],
    file: 0,
    firstLine: before.split("\n").length - 1,
    lineOf: (offset) => {
      const start = moved.find(({ until }) => offset < until)?.start;
      return positions(tests)(start ?? Math.max(0, offset - before.length)).line;
    },
  };
}

/** What of JUnit is not in ./junit, as javac names it. */
const NOT_HERE =
  /^\s*symbol:\s+(?:method (?:assert|assume)\w*|class (?:\w+Test|\w+Source|Test\w+|RepetitionInfo|Timeout|Tag|Order|ExtendWith|TempDir))\b|\borg\.junit\./m;
const HERE =
  "\nOf JUnit 5, this playground has the usual assertions, and `@Test`, `@Nested`, `@DisplayName`, `@Disabled`, `@BeforeEach`, `@AfterEach`, `@BeforeAll` and `@AfterAll`; no parameterized, repeated or dynamic tests.";

/** What javac says of an assertion without a form for such arguments, before it lists each form that is there. */
const NO_FORM = /^no suitable method found for ((?:assert\w*|fail)\(.*\))\n[\s\S]*\bAssertions\./;

/** What javac says of the tests, the program being right without them. */
export function mistakes(
  diagnostics: JavacDiagnostic[],
  files: SourceFile[],
  { file, lineOf }: Composed,
): string {
  const lines = diagnostics
    .filter((d) => d.severity === "error")
    .map((d) => {
      const form = NO_FORM.exec(d.message)?.[1];
      const message = form
        ? `no suitable method found for ${form}\nThis playground's JUnit has no such form of it.`
        : explained(d.message, files);
      return d.fileName === files[file]?.path && d.startPosition >= 0
        ? `line ${lineOf(d.startPosition) + 1}: ${message}`
        : message;
    });
  return lines.join("\n") + (lines.some((line) => NOT_HERE.test(line)) ? HERE : "");
}

/** A test that javac refuses. */
export interface Refused {
  name: string;
  /** Its line (from 0) in the tests. */
  line: number;
  why: string;
  /** The reason of its `@Disabled`, or of its class's: it is skipped. */
  disabled?: string;
}

/** The text of an annotation in what stands before a brace, or an empty one. `code` is `head` without `NO_CODE`. */
const annotation = (name: string, head: string, code: string): string | undefined => {
  const at = code.search(new RegExp(`@(?:\\w+\\.)*${name}\\b`));
  if (at < 0) return undefined;
  return /^@[\w.]+\s*\(\s*"((?:\\.|[^"\\])*)"/.exec(head.slice(at))?.[1] ?? "";
};

/** A method that is a test, as the text has it. */
interface Written {
  /** As the verdict calls it: by its `@DisplayName`, if it has one. */
  name: string;
  start: number;
  /** The reason of its `@Disabled`, or of that of a class around it, the nearest first. */
  disabled: string | undefined;
}

/** The methods with a `@Test`, or another annotation of JUnit's that makes a test, in a class or not. */
function testMethods(text: string): (Written & { end: number })[] {
  const code = text.replace(NO_CODE, (none) => none.replace(/[^\n]/g, " "));
  const found: (Written & { end: number })[] = [];
  /** What each open brace belongs to: a test, or something else, which may be disabled. */
  const open: { test?: Written | undefined; disabled: string | undefined }[] = [];
  let round = 0;
  let from = 0;
  for (const { 0: token, index } of code.matchAll(/[{}();]/g)) {
    if (token === "(") round++;
    else if (token === ")") round--;
    if (round > 0 || token === "(" || token === ")") continue;
    if (token === "{") {
      const said = code.slice(from, index);
      const start = index - said.trimStart().length;
      const name = /(\w+)\s*\([^()]*\)\s*(?:throws[^{]*)?$/.exec(said)?.[1];
      const isTest = /@(?:\w+\.)*(?:\w*Test|TestFactory|TestTemplate)\b/.test(said);
      const inTest = open.some((outer) => outer.test !== undefined);
      const head = [text.slice(start, index), code.slice(start, index)] as const;
      const disabled = annotation("Disabled", ...head) ?? open.at(-1)?.disabled;
      open.push({
        disabled,
        test:
          name && isTest && !inTest
            ? { name: annotation("DisplayName", ...head) || name, start, disabled }
            : undefined,
      });
    } else if (token === "}") {
      const test = open.pop()?.test;
      if (test) found.push({ ...test, end: index + 1 });
    }
    from = index + 1;
  }
  return found;
}

/**
 * The program without the tests and the imports of theirs that javac refuses, all other places
 * unchanged, and those tests; or nothing, when something else is wrong too.
 */
export function withoutRefused(
  diagnostics: JavacDiagnostic[],
  files: SourceFile[],
  composed: Composed,
): { files: SourceFile[]; refused: Refused[] } | undefined {
  const { file, firstLine, lineOf } = composed;
  const { path, text } = files[file] as SourceFile;
  const errors = diagnostics.filter((d) => d.severity === "error");
  const first = text.split("\n", firstLine).join("\n").length;
  const parts = [
    ...testMethods(text).filter(({ start }) => start >= first),
    ...declarations(text)
      .filter(({ said }) => /^import\s/.test(said))
      .map(({ start, end }) => ({ start, end, name: undefined, disabled: undefined })),
  ].map((part) => ({
    ...part,
    errors: errors.filter(
      (d) => d.fileName === path && d.startPosition >= part.start && d.startPosition < part.end,
    ),
  }));
  if (errors.length === 0 || errors.some((d) => !parts.some((part) => part.errors.includes(d))))
    return undefined;
  let rest = text;
  const refused: Refused[] = [];
  for (const { start, end, name, disabled, errors } of parts) {
    if (errors.length === 0) continue;
    rest = rest.slice(0, start) + rest.slice(start, end).replace(/[^\n]/g, " ") + rest.slice(end);
    if (name === undefined) continue;
    refused.push({
      ...(disabled !== undefined && { disabled }),
      name,
      line: lineOf(start),
      why: mistakes(errors, files, composed),
    });
  }
  return { files: files.map((f, i) => (i === file ? { path, text: rest } : f)), refused };
}

/** A method with `@Test`, and how a program makes an object to call it on. */
export interface TestMethod {
  /** What its verdict is called. */
  name: string;
  method: string;
  /** The package of its class, and that class behind those around it, the outermost first. */
  pkg: string;
  classes: TestClass[];
  /** Why javac refuses it: it fails without running. */
  refused?: string;
  /** Why its author switched it off, or an empty text: it does not run. */
  disabled?: string;
}

interface TestClass {
  /** The simple name. */
  name: string;
  /** Whether its objects belong to one of the class around it: so for each of its tests. */
  inner: boolean;
  around: Around;
}

/** The methods around the tests of a class; those for all of them are static. */
interface Around {
  beforeAll: string[];
  before: string[];
  after: string[];
  afterAll: string[];
}
const NOTHING: Around = { beforeAll: [], before: [], after: [], afterAll: [] };

/** The tests among a program's classes, in the order of their text, or why one cannot run here. */
export function testsIn(
  listings: Listing[],
  path: string,
  firstLine: number,
  refused: Refused[] = [],
): TestMethod[] | string {
  const line = ({ line = 0 }: ClassMethod) => line - firstLine;
  const annotated = (methods: ClassMethod[], name: string) =>
    methods.filter((m) => m.annotations.has(`${API}.${name}`) && line(m) >= 0);
  /** The methods of a class around its tests, or why one cannot run here. */
  const around = (methods: ClassMethod[]): Around | string => {
    const all = { ...NOTHING };
    for (const [kind, name, isStatic] of [
      ["beforeAll", "BeforeAll", true],
      ["before", "BeforeEach", false],
      ["after", "AfterEach", false],
      ["afterAll", "AfterAll", true],
    ] as const) {
      const marked = annotated(methods, name);
      for (const m of marked)
        if (
          m.descriptor !== "()V" ||
          (m.flags & PRIVATE) !== 0 ||
          ((m.flags & STATIC) !== 0) !== isStatic
        )
          return `line ${line(m) + 1}: ${m.name}: a method with @${name} takes nothing, returns nothing, is not private and is ${isStatic ? "" : "not "}static`;
      all[kind] = marked.map((m) => m.name);
    }
    return all;
  };
  const found: (TestMethod & { line: number })[] = refused.map(({ name, line, why, disabled }) => ({
    name,
    method: "",
    pkg: "",
    classes: [],
    ...(disabled === undefined ? { refused: why } : { disabled }),
    line,
  }));
  /** A class behind those around it, or nothing if no other code can make its object. */
  const nested = (owner: string): Listing[] | undefined => {
    const names = owner.split("$");
    const all = names.map((_, i) =>
      listings.find((l) => l.name === names.slice(0, i + 1).join("$")),
    );
    // A class in a method has a number before its name.
    return names.every((name) => /^\D/.test(name)) && all.every((l) => l !== undefined)
      ? all
      : undefined;
  };
  /** How an object of a class is made: from nothing, or from one of the class around it. */
  const made = ({ methods, flags }: Listing, outside?: Listing) => {
    const takes = (descriptor: string) =>
      (flags & ABSTRACT) === 0 &&
      methods.some(
        (m) => m.name === "<init>" && (m.flags & PRIVATE) === 0 && m.descriptor === descriptor,
      );
    if (takes("()V")) return "alone";
    return outside && takes(`(L${outside.name.replaceAll(".", "/")};)V`) ? "inner" : undefined;
  };
  for (const { name: owner, file, methods } of listings) {
    if (file !== path) continue;
    const tests = annotated(methods, "Test");
    if (tests.length === 0) continue;
    const listed = nested(owner) ?? [];
    const ways = listed.map((l, i) => made(l, listed[i - 1]));
    // From the last that needs no other, each object is made from the one before.
    const first = ways.lastIndexOf("alone");
    const classes: TestClass[] = [];
    for (const [i, l] of listed.entries()) {
      const all = around(l.methods);
      if (typeof all === "string") return all;
      classes.push({
        name: l.name.split(/[.$]/).at(-1) ?? "",
        inner: ways[i] === "inner",
        // Where no object is made, only what runs without one.
        around: i < first ? { ...NOTHING, beforeAll: all.beforeAll, afterAll: all.afterAll } : all,
      });
    }
    for (const test of tests) {
      // Its own first, then that of the nearest class that is disabled.
      const disabled = [test, ...listed.toReversed()].find(({ annotations }) =>
        annotations.has(`${API}.Disabled`),
      );
      const at = `line ${line(test) + 1}: `;
      if (test.descriptor !== "()V" || (test.flags & (PRIVATE | STATIC)) !== 0)
        return `${at}${test.name}: a test takes nothing and returns nothing, and is not private or static`;
      if (first < 0 || ways.includes(undefined, first))
        return `${at}${test.name}: the class of a test is not abstract, is not inside a method, and has a constructor that takes nothing`;
      found.push({
        ...(disabled && { disabled: disabled.annotations.get(`${API}.Disabled`) ?? "" }),
        name: test.annotations.get(`${API}.DisplayName`) ?? test.name,
        method: test.name,
        pkg: owner.slice(0, Math.max(0, owner.lastIndexOf("."))),
        // Nothing of the class runs for it.
        classes: disabled ? [] : classes,
        line: line(test),
      });
    }
  }
  return found.sort((a, b) => a.line - b.line).map(({ line: _, ...test }) => test);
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
 * argument is; what the program prints goes nowhere. The files that the program opens follow (`FILES`).
 */
export function testLauncher(tests: TestMethod[], files: boolean): Launcher {
  const pkg = tests.find((test) => test.classes.length > 0)?.pkg ?? "";
  const header = pkg === "" ? "" : `package ${pkg};\n`;
  // The classes as the launcher sees them (./launcher.ts): their methods, and the classes in them.
  interface Stub {
    inner: boolean;
    methods: Set<string>;
    inside: Map<string, Stub>;
  }
  const outermost = new Map<string, Stub>();
  /** By their names, `Outer.Inner`: what the classes with a `@BeforeAll` call. */
  const once = new Map<string, string[]>();
  /** The last test in each class. */
  const last = new Map<string, number>();
  /** The name of the class at `depth` of those around a test. */
  const full = (classes: TestClass[], depth: number) =>
    classes
      .slice(0, depth + 1)
      .map(({ name }) => name)
      .join(".");
  for (const [i, { method, classes }] of tests.entries()) {
    let beside = outermost;
    for (const [depth, { name, inner, around }] of classes.entries()) {
      const { beforeAll, before, after, afterAll } = around;
      const stub = beside.get(name) ?? { inner, methods: new Set(), inside: new Map() };
      beside.set(name, stub);
      for (const m of [...beforeAll, ...afterAll]) stub.methods.add(`static void ${m}`);
      for (const m of [...before, ...after]) stub.methods.add(`void ${m}`);
      if (depth === classes.length - 1) stub.methods.add(`void ${method}`);
      beside = stub.inside;
      const of = full(classes, depth);
      if (beforeAll.length > 0)
        once.set(
          of,
          beforeAll.map((m) => `${of}.${m}();`),
        );
      last.set(of, i);
    }
  }
  const prepared = [...once.keys()];
  const stubs = (classes: Map<string, Stub>, top: boolean): string[] =>
    [...classes].map(([name, { inner, methods, inside }]) => {
      const own = [...methods].map((m) => `${m}() throws java.lang.Throwable {}`);
      return `${top || inner ? "" : "static "}class ${name} { ${[...own, ...stubs(inside, false)].join(" ")} }`;
    });
  const calls = tests.map(({ method, classes, refused, disabled }, i) => {
    if (disabled !== undefined) return `      case ${i} -> {}`;
    if (refused !== undefined)
      return `      case ${i} -> throw new java.lang.AssertionError(${JSON.stringify(refused)});`;
    const names = classes.map((_, depth) => full(classes, depth));
    const first = classes.findLastIndex(({ inner }) => !inner);
    const all = names.filter((of) => once.has(of)).map((of) => `once(${prepared.indexOf(of)});`);
    // What runs after the test, the innermost class first.
    const after: string[] = [];
    const afterAll: string[] = [];
    for (const [depth, { name, around }] of classes.entries()) {
      if (depth >= first) {
        const made = depth === first ? `new ${names[depth]}()` : `on${depth - 1}.new ${name}()`;
        all.push(`var on${depth} = ${made};`, ...around.before.map((m) => `on${depth}.${m}();`));
        after.unshift(...around.after.map((m) => `on${depth}.${m}();`));
      }
      if (last.get(names[depth] ?? "") === i)
        afterAll.unshift(...around.afterAll.map((m) => `${names[depth]}.${m}();`));
    }
    // Each runs whatever the test and those before it do, and what was thrown first is the verdict. The
    // objects are there only if their constructors ended.
    const body = [`on${classes.length - 1}.${method}();`, ...after, ...afterAll].map(
      (call) =>
        `try { ${call} } catch (java.lang.Throwable thrown) { first = first(first, thrown); }`,
    );
    return `      case ${i} -> { ${all.join(" ")} java.lang.Throwable first = null; ${body.join(" ")} if (first != null) throw first; }`;
  });
  return {
    main: pkg === "" ? LAUNCHER : `${pkg}.${LAUNCHER}`,
    path: `${pkg === "" ? "" : `${pkg.replaceAll(".", "/")}/`}${LAUNCHER}.class`,
    assertions: true,
    files: [
      ...[...outermost].map((one) => ({
        path: `${one[0]}.java`,
        text: `${header}${stubs(new Map([one]), true).join("")}\n`,
      })),
      UNEQUAL,
      {
        path: `${LAUNCHER}.java`,
        text: `${header}class ${LAUNCHER} {
  public static void main(java.lang.String[] args) throws java.io.IOException {
    // Called again when no thread has a turn to come (./program.ts): the test that began waits.
    if (args.length == 0) return;
    ${TIME_ZONE()}${files ? FILES(2) : ""}
    var report = java.lang.System.err;
    java.lang.String[] names = {${tests.map(({ name }) => JSON.stringify(name)).join(", ")}};
    // Why a test does not run, where its author switched it off.
    java.lang.String[] disabled = {${tests.map((test) => JSON.stringify(test.disabled ?? null)).join(", ")}};
    var nowhere = new java.io.PrintStream(new java.io.OutputStream() {
      public void write(int b) {}
    });
    java.lang.System.setOut(nowhere);
    java.lang.System.setErr(nowhere);
    for (int i = java.lang.Integer.parseInt(args[1]); i < ${tests.length}; i++) {
      report.println(args[0] + "begin " + line(names[i]));
      if (disabled[i] != null) {
        report.println(args[0] + "skip " + line(disabled[i]));
        continue;
      }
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

  /** Whether the methods for all tests of a class have run, and what one threw: each test fails of it. */
  static final boolean[] begun = new boolean[${once.size}];
  static final java.lang.Throwable[] broken = new java.lang.Throwable[${once.size}];

  static void once(int index) throws java.lang.Throwable {
    if (!begun[index]) {
      begun[index] = true;
      try {
        switch (index) {
${[...once.values()].map((calls, i) => `          case ${i} -> { ${calls.join(" ")} }`).join("\n")}
        }
      } catch (java.lang.Throwable thrown) {
        broken[index] = thrown;
      }
    }
    if (broken[index] != null) throw broken[index];
  }

  /** The first that a test and what runs after it threw, which keeps the others, as in JUnit. */
  static java.lang.Throwable first(java.lang.Throwable first, java.lang.Throwable thrown) {
    if (first == null) return thrown;
    if (first != thrown) first.addSuppressed(thrown);
    return first;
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
