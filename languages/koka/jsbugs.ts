/**
 * Known bugs of Koka's JavaScript backend on the pinned commit (the framework's docs/plan.md
 * D59), found in the JavaScript it generates. Pure, so that the unit tests
 * need no compiler.
 *
 * A self tail call becomes a loop that assigns the new arguments to the
 * parameters one after another:
 *
 *   var _x8 = Node(Black, l, k, v, r);   // temporaries for what it builds
 *   z = z.zip.zip;                       // a parameter, assigned
 *   k = z.key;                           // another, computed from `z`
 *   continue tailcall;
 *
 * An argument that reads a parameter assigned before it (`k = z.key` after
 * `z = …`) reads the new value where the call means the old one, so the call
 * passes wrong arguments: the program fails (a TypeError on a value that is
 * not there) or computes something else. Native Koka compiles to C and is not
 * affected. No tail call of a correct translation reads a parameter after
 * assigning it, so a program with one is wrong by construction.
 */
import type { Message } from "./messages.ts";

/** A tail call that reads, in the argument for `read`, the parameter `assigned`, which an earlier line of the call has already assigned. */
export interface TailCallHazard {
  /** The function containing the call, as the generated code names it. */
  fun: string;
  /** The parameter that is assigned first. */
  assigned: string;
  /** The parameter whose new value reads it. */
  read: string;
}

const ASSIGN = /^\s*(?:var\s+)?([\w$]+)\s*=\s*(.*);\s*$/;
const FUNCTION = /^(?:export\s+)?function\s+([\w$]+)\s*\(/;

function mentions(expression: string, name: string): boolean {
  const escaped = name.replace(/\$/g, "\\$");
  return new RegExp(`(?<![\\w$.])${escaped}(?![\\w$])`).test(expression);
}

/** The tail calls in generated JavaScript that read a parameter after assigning it. */
export function tailCallHazards(js: string): TailCallHazard[] {
  const found: TailCallHazard[] = [];
  const lines = js.split("\n");
  let fun = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const declared = FUNCTION.exec(line);
    if (declared?.[1] !== undefined) fun = declared[1];
    if (!/^\s*\/\/ tail call\s*$/.test(line)) continue;
    const assigned = new Set<string>();
    for (let j = i + 1; j < lines.length; j++) {
      const statement = lines[j] ?? "";
      if (/continue tailcall;/.test(statement)) break;
      const match = ASSIGN.exec(statement);
      if (!match || match[1] === undefined || match[2] === undefined) continue;
      const [, target, value] = match;
      for (const earlier of assigned)
        if (mentions(value, earlier)) found.push({ fun, assigned: earlier, read: target });
      // A temporary (`var _x1 = …`) is not a parameter: it only holds a value.
      if (!/^\s*var\s/.test(statement)) assigned.add(target);
    }
  }
  return found;
}

/**
 * The hazards as error messages on the functions' declarations in `source`
 * (the program the compiler was given; lines count from 1), one per function.
 * A function the source does not declare (a generated one) gets line 0.
 */
export function hazardMessages(js: string, source: string): Message[] {
  const byFunction = new Map<string, TailCallHazard[]>();
  for (const hazard of tailCallHazards(js))
    byFunction.set(hazard.fun, [...(byFunction.get(hazard.fun) ?? []), hazard]);
  const lines = source.split("\n");
  const names = (list: string[]) => [...new Set(list)].map((n) => `\`${n}\``).join(", ");
  return [...byFunction].map(([fun, hazards]): Message => {
    // Koka's `balance-red` is `balance_red` in JavaScript.
    const declaration = new RegExp(`\\bfun\\s+(?:${fun.replace(/_/g, "[-_]")})\\b`);
    const message =
      `not run: Koka's JavaScript backend generated wrong code for \`${fun}\`. ` +
      `A self tail call assigns the parameter ${names(hazards.map((h) => h.assigned))} and then ` +
      `reads it again to compute ${names(hazards.map((h) => h.read))}, so the call passes ` +
      "the wrong arguments. This is a known bug of the JavaScript backend; native Koka " +
      "compiles to C and is not affected.";
    const at = lines.findIndex((l) => declaration.test(l));
    if (at < 0) return { line: 0, column: 0, severity: "error", message };
    return {
      line: at + 1,
      column: (lines[at]?.search(declaration) ?? 0) + 1,
      severity: "error",
      message,
    };
  });
}
