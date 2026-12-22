/** The names a document defines, and those that hold where the cursor is. */
import {
  type Atom,
  type Datum,
  type List,
  nameOf,
  operatorOf,
  read,
  type Str,
  within,
} from "./reader.ts";

export interface Defined {
  /** In capitals, as Common Lisp has it. */
  name: string;
  kind:
    | "function"
    | "macro"
    | "generic function"
    | "variable"
    | "constant"
    | "class"
    | "condition"
    | "structure"
    | "type"
    | "accessor";
  /** `(half n)`, or the name. */
  signature: string;
  documentation?: string;
  /** Where its name stands. */
  atom: Atom;
}

const KINDS: Record<string, Defined["kind"]> = {
  DEFUN: "function",
  DEFMACRO: "macro",
  "DEFINE-MODIFY-MACRO": "macro",
  DEFGENERIC: "generic function",
  DEFMETHOD: "generic function",
  DEFVAR: "variable",
  DEFPARAMETER: "variable",
  DEFCONSTANT: "constant",
  "DEFINE-SYMBOL-MACRO": "variable",
  DEFCLASS: "class",
  "DEFINE-CONDITION": "condition",
  DEFSTRUCT: "structure",
  DEFTYPE: "type",
  "DEFINE-SETF-EXPANDER": "accessor",
};

/** Forms that give variables a value, of which each second item is a place. */
const SETS = new Set(["SETF", "SETQ", "PSETF", "PSETQ"]);

/** Forms whose own forms are at the top as well, or may define functions all the same. */
const AROUND = new Set([
  "PROGN",
  "EVAL-WHEN",
  "LOCALLY",
  "LET",
  "LET*",
  "FLET",
  "LABELS",
  "WHEN",
  "UNLESS",
]);

const isAtom = (datum: Datum | undefined): datum is Atom => datum?.type === "atom";
const isList = (datum: Datum | undefined): datum is List => datum?.type === "list";
const named = (datum: Datum | undefined, name: string) =>
  isAtom(datum) && nameOf(datum).name === name;

/** A string's text without its quotes. */
const words = (text: string, { start, end }: Str) =>
  text.slice(start + 1, end - 1).replace(/\\(.)/gs, "$1");

export function definitions(text: string, forms: readonly Datum[] = read(text).forms): Defined[] {
  const found: Defined[] = [];
  /** The slots of each structure, for one that includes it. */
  const structures = new Map<string, Atom[]>();
  const add = (atom: Atom, kind: Defined["kind"], more: Partial<Defined> = {}) => {
    const { name } = nameOf(atom);
    found.push({ name, kind, signature: atom.text, atom, ...more });
  };

  const visit = (form: Datum): void => {
    if (form.type === "marked" && form.datum && /^#[+-]/.test(form.mark)) visit(form.datum);
    const operator = operatorOf(form);
    if (!operator || !isList(form)) return;
    const [, second, third, ...rest] = form.items;
    if (AROUND.has(operator)) {
      for (const inner of form.items.slice(1)) visit(inner);
      return;
    }
    if (operator === "MULTIPLE-VALUE-SETQ" && isList(second))
      for (const name of second.items) if (isAtom(name)) add(name, "variable");
    if (SETS.has(operator))
      for (let i = 1; i < form.items.length; i += 2) {
        const place = form.items[i];
        if (isAtom(place)) add(place, "variable");
        if (!isList(place)) continue;
        // (setf (values a b) ...), and (setf (fdefinition 'name) ...)
        const [kind, of] = place.items;
        if (named(kind, "VALUES"))
          for (const name of place.items.slice(1)) if (isAtom(name)) add(name, "variable");
        if (
          (named(kind, "FDEFINITION") || named(kind, "SYMBOL-FUNCTION")) &&
          of?.type === "marked" &&
          isAtom(of.datum)
        )
          add(of.datum, "function");
      }
    if (operator === "DECLAIM")
      for (const declaration of form.items.slice(1))
        if (isList(declaration) && named(declaration.items[0], "SPECIAL"))
          for (const name of declaration.items.slice(1)) if (isAtom(name)) add(name, "variable");

    const kind = KINDS[operator];
    const head = isList(second) ? second.items[0] : second;
    // (defun (setf name) ...) defines no name of its own.
    if (!kind || !isAtom(head) || (isList(second) && kind !== "structure")) return;
    const own: Partial<Defined> = {};
    const said = documentation(kind, third, rest);
    if (said) own.documentation = words(text, said);
    const parameters = [third, ...rest].find((d): d is List => isList(d) && d.plain);
    if (["function", "macro", "generic function"].includes(kind) && parameters)
      own.signature =
        `(${head.text} ${text.slice(parameters.start + 1, parameters.end - 1).replace(/\s+/g, " ")}`.trim() +
        ")";
    add(head, kind, own);

    if (kind === "class" || kind === "condition")
      for (const slot of isList(rest[0]) ? rest[0].items : [])
        if (isList(slot))
          for (const [i, key] of slot.items.entries()) {
            const of = slot.items[i + 1];
            if (isAtom(key) && /^:(accessor|reader|writer)$/i.test(key.text) && isAtom(of))
              add(of, "accessor", {
                signature: `(${of.text} ${head.text})`,
              });
          }
    if (kind === "structure") structure(form, second as Datum, head, structures, add);
  };
  for (const form of forms) visit(form);
  return found;
}

/** The documentation string of a definition, by where each kind has it. */
function documentation(
  kind: Defined["kind"],
  third: Datum | undefined,
  rest: Datum[],
): Str | undefined {
  // Of a function whose only form is a string it is the value.
  const direct =
    kind === "structure"
      ? third
      : kind === "variable" || kind === "constant" || rest.length > 1
        ? rest[0]
        : undefined;
  if (direct?.type === "string") return direct;
  for (const option of rest)
    if (isList(option) && named(option.items[0], "DOCUMENTATION")) {
      const [, string] = option.items;
      if (string?.type === "string") return string;
    }
  return undefined;
}

/** What `defstruct` defines beside the type: its constructor, copier, predicate and accessors. */
function structure(
  form: List,
  second: Datum,
  head: Atom,
  structures: Map<string, Atom[]>,
  add: (atom: Atom, kind: Defined["kind"], more: Partial<Defined>) => void,
): void {
  const lower = head.text;
  const more = (made: string, kind: Defined["kind"], signature: string) =>
    add(head, kind, { name: made.toUpperCase(), signature });
  let slots = form.items
    .slice(2)
    .map((slot) => (isList(slot) ? slot.items[0] : slot))
    .filter(isAtom);

  let prefix = `${lower}-`;
  let makers = [`make-${lower}`];
  let copier: string | undefined = `copy-${lower}`;
  let predicate: string | undefined = `${lower}-p`;
  let first = true;
  for (const option of isList(second) ? second.items.slice(1) : []) {
    const [key, value] = isList(option) ? option.items : [option];
    if (!isAtom(key)) continue;
    const given = isAtom(value) ? nameOf(value).name : undefined;
    const none = given === "NIL";
    switch (nameOf(key).name) {
      case "INCLUDE":
        slots = [...(structures.get(given ?? "") ?? []), ...slots];
        break;
      case "CONC-NAME":
        prefix = !given || none ? "" : (value as Atom).text.replace(/^[:#]+/, "");
        break;
      case "CONSTRUCTOR":
        if (none) makers = [];
        else if (given) {
          makers = [...(first ? [] : makers), (value as Atom).text];
          first = false;
        }
        break;
      case "COPIER":
        if (value) copier = none ? undefined : (value as Atom).text;
        break;
      case "PREDICATE":
        if (value) predicate = none ? undefined : (value as Atom).text;
        break;
    }
  }
  structures.set(nameOf(head).name, slots);
  const keys = slots.map((slot) => ` ${slot.text}`).join("");
  for (const maker of makers) more(maker, "function", `(${maker}${keys ? ` &key${keys}` : ""})`);
  if (copier) more(copier, "function", `(${copier} ${lower})`);
  if (predicate) more(predicate, "function", `(${predicate} object)`);
  for (const slot of slots) {
    const accessor = `${prefix}${slot.text}`;
    add(slot, "accessor", {
      name: accessor.toUpperCase(),
      signature: `(${accessor} ${lower})`,
    });
  }
}

/** The names that the forms around an offset bind: parameters, and the variables of `let`. */
export function locals(form: Datum, offset: number): Atom[] {
  const found: Atom[] = [];
  const names = (list: Datum | undefined) => {
    if (!isList(list)) return;
    for (const item of list.items) {
      const atom = isList(item) ? item.items[0] : item;
      if (isAtom(atom) && !atom.text.startsWith("&")) found.push(atom);
    }
  };
  for (const list of within(form)) {
    if (!isList(list) || !list.plain || offset < list.start || offset > list.end) continue;
    const [, second, third, ...rest] = list.items;
    switch (operatorOf(list)) {
      case "DEFUN":
      case "DEFMACRO":
        names(third);
        break;
      case "DEFMETHOD":
        names([third, ...rest].find(isList));
        break;
      case "LAMBDA":
      case "LET":
      case "LET*":
      case "DO":
      case "DO*":
      case "DESTRUCTURING-BIND":
      case "MULTIPLE-VALUE-BIND":
      case "WITH-SLOTS":
        names(second);
        break;
      case "FLET":
      case "LABELS":
        names(second);
        for (const each of isList(second) ? second.items : [])
          if (isList(each) && offset >= each.start && offset <= each.end) names(each.items[1]);
        break;
      case "DOLIST":
      case "DOTIMES":
      case "WITH-OPEN-FILE":
      case "WITH-OUTPUT-TO-STRING":
      case "WITH-INPUT-FROM-STRING":
        if (isList(second) && isAtom(second.items[0])) found.push(second.items[0]);
        break;
      case "LOOP":
        for (const [i, item] of list.items.entries()) {
          const of = list.items[i + 1];
          if (isAtom(item) && /^:?(for|as|with)$/i.test(item.text) && isAtom(of)) found.push(of);
        }
        break;
    }
  }
  return found;
}
