/**
 * The class a program is started by. It calls the program's `main` and does as `java` does with
 * an exception that nobody catches, in any thread: it prints it with its causes and what they
 * suppressed. (TeaVM's own `printStackTrace` prints less.) Called again when no thread has a turn to
 * come (./program.ts), it exits if one has not ended: each waits for what only another could do.
 *
 * The program's class is one that a compact source file leaves without a name that other source
 * could use. So the launcher is compiled beside a stub of that class, and only its own class
 * files join the program's. It names Java's classes in full: the program may have a `Math` or a
 * `String` of its own.
 */
import type { TextDocument } from "@paidia/worker";
import { type ClassMethod, type Listing, listClass } from "./bytecode.ts";
import type { SourceFile } from "./sources.ts";

export const LAUNCHER = "Launcher$";
const PUBLIC = 0x1;
export const PRIVATE = 0x2;
export const STATIC = 0x8;
export const ABSTRACT = 0x400;

/** The statement that gives a program the reader's time zone. */
export const TIME_ZONE = (): string =>
  `java.lang.System.setProperty("user.timezone", ${JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone)});`;

/**
 * The statements that write the files a program opens into its file system. `args` has them from `at` on:
 * their number, then the name and the text of each.
 */
export const FILES = (at: number): string => `
    for (int i = 0; i < java.lang.Integer.parseInt(args[${at}]); i++) {
      var file = new java.io.File(args[${at + 1} + 2 * i]);
      if (file.getParentFile() != null) file.getParentFile().mkdirs();
      try (var out = new java.io.FileOutputStream(file)) {
        out.write(args[${at + 2} + 2 * i].getBytes(java.nio.charset.StandardCharsets.UTF_8));
      }
    }`;

/** Those files as arguments; empty without one, and the launcher is then made without `FILES`. */
export function fileArguments(beside: TextDocument["files"]): string[] {
  const opened = beside.filter(({ name }) => !name.endsWith(".java"));
  return opened.length === 0
    ? []
    : [`${opened.length}`, ...opened.flatMap(({ name, text }) => [name, text])];
}

/**
 * The `main` that Java starts of a class that has one (JEP 512: the one with arguments first), or
 * a sentence when Java starts none.
 */
function mainOf({ methods, flags }: Pick<Listing, "methods" | "flags">) {
  const main = methods
    .filter((m) => m.name === "main" && (m.flags & PRIVATE) === 0)
    .filter((m) => /^\((?:\[Ljava\/lang\/String;)?\)V$/.test(m.descriptor))
    .sort((a, b) => b.descriptor.length - a.descriptor.length)[0];
  if (main === undefined) return "Java does not start a private `main`: leave out `private`.";
  if ((main.flags & STATIC) !== 0) return main;
  if ((flags & ABSTRACT) !== 0)
    return "Java does not start a `main` that is not static in an abstract class.";
  return methods.some(
    (m) => m.name === "<init>" && m.descriptor === "()V" && (m.flags & PRIVATE) === 0,
  )
    ? main
    : "Java starts a `main` that is not static only in a class with a constructor that takes nothing and is not private.";
}

/** The program's own arguments, after the files. */
const REST =
  "java.util.Arrays.copyOfRange(args, 1 + 2 * java.lang.Integer.parseInt(args[0]), args.length)";

export interface Launcher {
  /** What to compile. */
  files: SourceFile[];
  /** Its class file, which begins the names of those of the classes in it; the class to start, `pkg.Launcher$`. */
  path: string;
  main: string;
  /** Whether `assert` is checked, as with `java -ea`. */
  assertions?: boolean;
}

/**
 * The launcher of `main` in the class `name` (`pkg.Name`), in the reader's time zone. With `files` they are
 * the first of its arguments, and not of the program's.
 */
function launcher(name: string, main: ClassMethod, files: boolean): Launcher {
  const dot = name.lastIndexOf(".");
  const [pkg, simple] = [name.slice(0, Math.max(0, dot)), name.slice(dot + 1)];
  const header = pkg === "" ? "" : `package ${pkg};\n`;
  const isStatic = (main.flags & STATIC) !== 0;
  const takes = main.descriptor !== "()V";
  const call = `${isStatic ? simple : `new ${simple}()`}.main(${takes ? (files ? REST : "args") : ""})`;
  return {
    main: pkg === "" ? LAUNCHER : `${pkg}.${LAUNCHER}`,
    path: `${pkg === "" ? "" : `${pkg.replaceAll(".", "/")}/`}${LAUNCHER}.class`,
    files: [
      {
        path: `${simple}.java`,
        text: `${header}class ${simple} { ${main.flags & PUBLIC ? "public " : ""}${isStatic ? "static " : ""}void main(${takes ? "java.lang.String[] args" : ""}) throws java.lang.Throwable {} }\n`,
      },
      {
        path: `${LAUNCHER}.java`,
        text: `${header}class ${LAUNCHER} {
  static boolean begun, returned;

  public static void main(java.lang.String[] args) throws java.lang.Throwable {
    if (begun) {
      if (!returned || java.lang.Thread.activeCount() > 1) java.lang.System.exit(1);
      return;
    }
    begun = true;
    ${TIME_ZONE()}${files ? FILES(0) : ""}
    java.lang.Thread.setDefaultUncaughtExceptionHandler(${LAUNCHER}::uncaught);
    try {
      ${call};
    } catch (java.lang.Throwable thrown) {
      var thread = java.lang.Thread.currentThread();
      thread.getUncaughtExceptionHandler().uncaughtException(thread, thrown);
      throw thrown;
    } finally {
      returned = true;
    }
  }

  static void uncaught(java.lang.Thread thread, java.lang.Throwable thrown) {
    java.lang.System.err.print("Exception in thread \\"" + thread.getName() + "\\" ");
    print(thrown, "", "", new java.lang.StackTraceElement[0], new java.util.ArrayList<>());
  }

  static void print(java.lang.Throwable t, java.lang.String indent, java.lang.String head,
      java.lang.StackTraceElement[] outer, java.util.List<java.lang.Throwable> printed) {
    for (var other : printed) {
      if (other == t) {
        java.lang.System.err.println(indent + head + "[CIRCULAR REFERENCE: " + t + "]");
        return;
      }
    }
    printed.add(t);
    java.lang.System.err.println(indent + head + t);
    var trace = t.getStackTrace();
    int common = 0;
    while (common < java.lang.Math.min(trace.length, outer.length)
        && trace[trace.length - 1 - common].equals(outer[outer.length - 1 - common])) common++;
    for (int i = 0; i < trace.length - common; i++)
      java.lang.System.err.println(indent + "\\tat " + trace[i]);
    if (common > 0) java.lang.System.err.println(indent + "\\t... " + common + " more");
    for (var s : t.getSuppressed())
      print(s, indent + "\\t", "Suppressed: ", trace, printed);
    if (t.getCause() != null) print(t.getCause(), indent, "Caused by: ", trace, printed);
  }
}
`,
      },
    ],
  };
}

/** What starts the program whose class `name` has a `main`, or why Java does not start it. */
export function programLauncher(
  classes: Map<string, Int8Array>,
  name: string,
  files: boolean,
): Launcher | string {
  const own = classes.get(`${name.replaceAll(".", "/")}.class`) as Int8Array;
  const main = mainOf(listClass(new Uint8Array(own)));
  return typeof main === "string" ? main : launcher(name, main, files);
}
