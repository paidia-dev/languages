/**
 * Prints what a declaration bound, as Standard ML's own toplevel does
 * (`val x = 1 : int`, `datatype 'a t = A | B of 'a`), from SOSML's static
 * environment. SOSML's own printing uses `:` without a space, arrows as `→`
 * and a block syntax for datatypes; this is the conventional notation.
 */
import {
  CONSTRUCTOR,
  EXCEPTION,
  type State,
  type StaticBasis,
  type Type,
  type TypeInformation,
  type Value,
} from "./sosml.ts";

/** Longest value printed whole; a longer one ends in `...`. */
const MAX_VALUE = 400;

/**
 * A type as SML writes it: ASCII arrows, no quantifier prefix (`∀ 'a . 'a list` is
 * `'a list`), a Basis type without its structure (`List.list` is `list`), and an
 * unresolved type variable `'_a` for SOSML's `'~A` without its ", '~A free" note.
 */
export function printType(type: Type): string {
  return type
    .toString()
    .replace(/^∀ .*? \. /, "")
    .replace(/, '~\w+(?:, '~\w+)* free$/, "")
    .replaceAll("'~", "'_")
    .replaceAll(" → ", " -> ")
    .replace(/\b([A-Z][\w']*)\.([a-z][\w']*)/g, (whole, structure: string, name: string) =>
      name === structure.toLowerCase() ? name : whole,
    );
}

function printValue(value: Value, state: State): string {
  const text = value.toString(state);
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)} ...` : text;
}

/** `exception E of int` from a name and its type `int -> exn`. */
export function exceptionText(name: string, type: string): string {
  const argument = type.endsWith(" -> exn") ? type.slice(0, -" -> exn".length) : undefined;
  return argument === undefined ? `exception ${name}` : `exception ${name} of ${argument}`;
}

/** The declaration of a datatype: `datatype 'a t = A | B of 'a * 'a t`. */
function datatypeText(basis: StaticBasis, information: TypeInformation): string {
  const head = information.type.toString();
  const constructors = information.constructors.map((name) => {
    const entry = basis.valueEnvironment[name];
    if (!entry) return name;
    const type = printType(entry[0]);
    const suffix = ` -> ${head}`;
    return type.endsWith(suffix) ? `${name} of ${type.slice(0, -suffix.length)}` : name;
  });
  return `datatype ${head} = ${constructors.join(" | ")}`;
}

/** A type declaration: `type t = int * string`, `type t`, or `datatype`. */
function typeText(basis: StaticBasis, name: string, information: TypeInformation): string {
  if (information.constructors.length > 0) return datatypeText(basis, information);
  const text = information.type.toString();
  // An abbreviation is stored as a function from the type to what it stands for.
  const arrow = text.indexOf(" → ");
  if (arrow >= 0)
    return `type ${text.slice(0, arrow)} = ${text.slice(arrow + 3).replaceAll(" → ", " -> ")}`;
  return `${information.allowsEquality ? "eqtype" : "type"} ${name === text ? name : text}`;
}

/** The lines of a structure's or signature's members, indented. */
function memberLines(basis: StaticBasis, indent: string): string[] {
  const lines: string[] = [];
  for (const [name, information] of Object.entries(basis.typeEnvironment))
    lines.push(`${indent}${typeText(basis, name, information)}`);
  const constructors = new Set(
    Object.values(basis.typeEnvironment).flatMap((information) => information.constructors),
  );
  for (const [name, entry] of Object.entries(basis.valueEnvironment)) {
    if (!entry || constructors.has(name)) continue;
    const type = printType(entry[0]);
    lines.push(
      `${indent}${entry[1] === EXCEPTION ? exceptionText(name, type) : `val ${name} : ${type}`}`,
    );
  }
  for (const [name, inner] of Object.entries(basis.structureEnvironment))
    lines.push(
      `${indent}structure ${name} : sig`,
      ...memberLines(inner, `${indent}  `),
      `${indent}end`,
    );
  return lines;
}

/** Everything a declaration bound, one printed line (or block) each, from `state`'s changes since the state with `stopId` before it. */
export function bindingsSince(state: State, stopId: number, withValues: boolean): string[] {
  const basis = state.getStaticChanges(stopId);
  const bindings: string[] = [];
  for (const [name, information] of Object.entries(basis.typeEnvironment))
    bindings.push(typeText(basis, name, information));
  const constructors = new Set(
    Object.values(basis.typeEnvironment).flatMap((information) => information.constructors),
  );
  for (const [name, entry] of Object.entries(basis.valueEnvironment)) {
    if (!entry || constructors.has(name)) continue;
    const [type, status] = entry;
    const printed = printType(type);
    if (status === EXCEPTION) {
      bindings.push(exceptionText(name, printed));
      continue;
    }
    const dynamic = withValues ? state.getDynamicValue(name) : undefined;
    // A constructor `open`ed from a structure has no datatype in this declaration.
    const kind = status === CONSTRUCTOR ? "con" : "val";
    bindings.push(
      dynamic
        ? `${kind} ${name} = ${printValue(dynamic[0], state)} : ${printed}`
        : `${kind} ${name} : ${printed}`,
    );
  }
  for (const [name, inner] of Object.entries(basis.structureEnvironment))
    bindings.push([`structure ${name} : sig`, ...memberLines(inner, "  "), "end"].join("\n"));
  for (const [name, inner] of Object.entries(basis.signatureEnvironment))
    bindings.push([`signature ${name} = sig`, ...memberLines(inner, "  "), "end"].join("\n"));
  for (const name of Object.keys(basis.functorEnvironment)) bindings.push(`functor ${name}`);
  return bindings;
}

/** What hover shows for a value name in scope, or undefined. */
export function describeValue(state: State, name: string): string | undefined {
  const entry = state.getStaticValue(name);
  if (!entry) return undefined;
  const type = printType(entry[0]);
  if (entry[1] === EXCEPTION) return exceptionText(name, type);
  return `${entry[1] === CONSTRUCTOR ? "con" : "val"} ${name} : ${type}`;
}

/** What hover shows for a type name in scope, or undefined. */
export function describeType(state: State, name: string): string | undefined {
  const information = state.getStaticType(name);
  if (!information) return undefined;
  // The constructors' types are in the value environment of the state.
  const basis: StaticBasis = {
    valueEnvironment: Object.fromEntries(
      information.constructors.map((c) => [c, state.getStaticValue(c)]),
    ),
    typeEnvironment: {},
    structureEnvironment: {},
    signatureEnvironment: {},
    functorEnvironment: {},
    getStructure: () => undefined,
    setValue: () => undefined,
  };
  return typeText(basis, name, information);
}
