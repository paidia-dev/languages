/**
 * The class a program is started by. It calls the program's `main` and does as `java` does with
 * an exception that nobody catches, in any thread: it prints it with its causes and what they
 * suppressed. (TeaVM's own `printStackTrace` prints less.)
 *
 * The program's class is one that a compact source file leaves without a name that other source
 * could use. So the launcher is compiled beside a stub of that class, and only its own class
 * files join the program's.
 */
import type { ClassMethod, Listing } from "./bytecode.ts";
import type { SourceFile } from "./sources.ts";

export const LAUNCHER = "Launcher$";
const PUBLIC = 0x1;
const PRIVATE = 0x2;
const STATIC = 0x8;
const ABSTRACT = 0x400;

/**
 * The `main` that Java starts of a class that has one (JEP 512: the one with arguments first), or
 * a sentence when Java starts none.
 */
export function mainOf({ methods, flags }: Pick<Listing, "methods" | "flags">) {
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

export interface Launcher {
  /** What to compile. */
  files: SourceFile[];
  /** Its class file, and the class to start, `pkg.Launcher$`. */
  path: string;
  main: string;
}

/** The launcher of `main` in the class `name` (`pkg.Name`), in the reader's time zone. */
export function launcher(name: string, main: ClassMethod): Launcher {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const dot = name.lastIndexOf(".");
  const [pkg, simple] = [name.slice(0, Math.max(0, dot)), name.slice(dot + 1)];
  const header = pkg === "" ? "" : `package ${pkg};\n`;
  const isStatic = (main.flags & STATIC) !== 0;
  const takes = main.descriptor !== "()V";
  const call = `${isStatic ? simple : `new ${simple}()`}.main(${takes ? "args" : ""})`;
  return {
    main: pkg === "" ? LAUNCHER : `${pkg}.${LAUNCHER}`,
    path: `${pkg === "" ? "" : `${pkg.replaceAll(".", "/")}/`}${LAUNCHER}.class`,
    files: [
      {
        path: `${simple}.java`,
        text: `${header}class ${simple} { ${main.flags & PUBLIC ? "public " : ""}${isStatic ? "static " : ""}void main(${takes ? "String[] args" : ""}) throws Throwable {} }\n`,
      },
      {
        path: `${LAUNCHER}.java`,
        text: `${header}class ${LAUNCHER} {
  public static void main(String[] args) throws Throwable {
    System.setProperty("user.timezone", ${JSON.stringify(timeZone)});
    Thread.setDefaultUncaughtExceptionHandler(${LAUNCHER}::uncaught);
    try {
      ${call};
    } catch (Throwable thrown) {
      Thread thread = Thread.currentThread();
      thread.getUncaughtExceptionHandler().uncaughtException(thread, thrown);
      throw thrown;
    }
  }

  static void uncaught(Thread thread, Throwable thrown) {
    System.err.print("Exception in thread \\"" + thread.getName() + "\\" ");
    print(thrown, "", "", new StackTraceElement[0], new java.util.ArrayList<>());
  }

  static void print(Throwable t, String indent, String head, StackTraceElement[] outer,
      java.util.List<Throwable> printed) {
    for (Throwable other : printed) {
      if (other == t) {
        System.err.println(indent + head + "[CIRCULAR REFERENCE: " + t + "]");
        return;
      }
    }
    printed.add(t);
    System.err.println(indent + head + t);
    StackTraceElement[] trace = t.getStackTrace();
    int common = 0;
    while (common < Math.min(trace.length, outer.length)
        && trace[trace.length - 1 - common].equals(outer[outer.length - 1 - common])) common++;
    for (int i = 0; i < trace.length - common; i++) System.err.println(indent + "\\tat " + trace[i]);
    if (common > 0) System.err.println(indent + "\\t... " + common + " more");
    for (Throwable s : t.getSuppressed()) print(s, indent + "\\t", "Suppressed: ", trace, printed);
    if (t.getCause() != null) print(t.getCause(), indent, "Caused by: ", trace, printed);
  }
}
`,
      },
    ],
  };
}
