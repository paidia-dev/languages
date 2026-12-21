/**
 * The class a program is started by. TeaVM hands an uncaught exception to JavaScript; `java`
 * prints it with its stack and its causes. This class does as `java` does, in Java, without the
 * frames of the exception's constructors and its own.
 *
 * It calls the program's `main`, whose class a compact source file leaves without a name that
 * other source could use. So it is compiled beside a stub of that class, and only its own class
 * file joins the program's.
 */
import type { ClassMethod } from "./bytecode.ts";
import type { SourceFile } from "./sources.ts";

const NAME = "Launcher$";
const PUBLIC = 1;
const STATIC = 8;

/** The `main` Java starts of a class's methods: the one with arguments first (JEP 512). */
export function mainOf(methods: ClassMethod[]): ClassMethod | undefined {
  const mains = methods.filter((m) => m.name === "main");
  return (
    mains.find((m) => m.descriptor === "([Ljava/lang/String;)V") ??
    mains.find((m) => m.descriptor === "()V")
  );
}

export interface Launcher {
  /** What to compile. */
  files: SourceFile[];
  /** The class file it is, and the class to start, `pkg.Launcher$`. */
  path: string;
  main: string;
}

/** The launcher of `main` in the class `name` (`pkg.Name`). */
export function launcher(name: string, main: ClassMethod): Launcher {
  const dot = name.lastIndexOf(".");
  const [pkg, simple] = [name.slice(0, Math.max(0, dot)), name.slice(dot + 1)];
  const header = pkg === "" ? "" : `package ${pkg};\n`;
  const isStatic = (main.flags & STATIC) !== 0;
  const takes = main.descriptor !== "()V";
  const call = `${isStatic ? simple : `new ${simple}()`}.main(${takes ? "args" : ""})`;
  return {
    main: pkg === "" ? NAME : `${pkg}.${NAME}`,
    path: `${pkg === "" ? "" : `${pkg.replaceAll(".", "/")}/`}${NAME}.class`,
    files: [
      {
        path: `${simple}.java`,
        text: `${header}class ${simple} { ${main.flags & PUBLIC ? "public " : ""}${isStatic ? "static " : ""}void main(${takes ? "String[] args" : ""}) throws Throwable {} }\n`,
      },
      {
        path: `${NAME}.java`,
        text: `${header}class ${NAME} {
  public static void main(String[] args) throws Throwable {
    try {
      ${call};
    } catch (Throwable thrown) {
      for (Throwable t = thrown; t != null; t = t.getCause()) t.setStackTrace(own(t));
      System.err.print("Exception in thread \\"main\\" ");
      thrown.printStackTrace();
      throw thrown;
    }
  }

  static StackTraceElement[] own(Throwable t) {
    StackTraceElement[] trace = t.getStackTrace();
    int from = 0;
    for (Class<?> c = t.getClass(); c != null; c = c.getSuperclass()) {
      for (int i = from; i < trace.length && trace[i].getMethodName().equals("<init>"); i++) {
        if (trace[i].getClassName().equals(c.getName())) from = i + 1;
      }
    }
    int to = from;
    while (to < trace.length && !trace[to].getClassName().endsWith("${NAME}")) to++;
    return java.util.Arrays.copyOfRange(trace, from, to);
  }
}
`,
      },
    ],
  };
}
