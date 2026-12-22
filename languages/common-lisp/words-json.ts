/**
 * Writes words.json (./words.ts): asks ECL itself, with words.lisp, and adds a line on each of the
 * names that programs use most and ECL says nothing about. Run by modules/languages/common-lisp.nix.
 *
 *   node languages/common-lisp/words-json.ts <ecl-dir> <driver.lisp> <out-file>
 */
import { writeFileSync } from "node:fs";
import { askWords } from "./ask-words.ts";
import { isCalled, type Word } from "./words.ts";

const [dir, driver, out] = process.argv.slice(2);
if (!dir || !driver || !out) throw new Error("usage: words-json.ts <ecl> <driver.lisp> <out>");

/** Parameters and a line for what ECL leaves without; the parameters are the standard's. */
const OWN: Record<string, [parameters: string | null, documentation: string]> = {
  "call-next-method": [
    "(&rest args)",
    "Calls the next most specific method, with the same arguments if none are given.",
  ],
  "cell-error-name": ["(condition)", "The name that was unbound or undefined."],
  "change-class": [
    "(instance new-class &rest initargs)",
    "Makes the object an instance of another class; slots they share keep their values.",
  ],
  "class-name": ["(class)", "The name of a class, a symbol."],
  "class-of": ["(object)", "The class of which the object is a direct instance."],
  compile: [
    "(name &optional definition)",
    "Compiles a function; here to bytecode, which functions are from the start.",
  ],
  "compute-restarts": [
    "(&optional condition)",
    "The restarts that can be invoked now, the innermost first.",
  ],
  continue: [
    "(&optional condition)",
    "Invokes the restart `continue`, such as that of `cerror`, if there is one.",
  ],
  declaim: [
    "(&rest declarations)",
    "Makes declarations for the whole program, such as `(special *x*)`.",
  ],
  defclass: [
    "(name (superclass*) (slot*) option*)",
    "Defines a class. A slot is a name, or `(name :initarg :key :initform form :accessor function)`.",
  ],
  defgeneric: [
    "(name (parameter*) option*)",
    "Defines a generic function, whose methods are chosen by the classes of its arguments.",
  ],
  defstruct: [
    "(name (slot | (slot initform))*)",
    "Defines a structure, with `make-name`, `name-p`, `copy-name` and `name-slot` for each slot. `(name option*)` in place of the name takes options, such as `(:include other)`.",
  ],
  "make-string": [
    "(length &key (initial-element #\\Space) (element-type 'character))",
    "Makes a string of so many characters, each the initial element.",
  ],
  "define-condition": [
    "(name (parent*) (slot*) option*)",
    "Defines a type of condition, as `defclass` does a class; `(:report ...)` says how it is printed.",
  ],
  defmethod: [
    "(name qualifier* ((parameter class)*) form*)",
    "Defines a method of a generic function. A qualifier is `:before`, `:after` or `:around`.",
  ],
  "destructuring-bind": [
    "(lambda-list expression &body body)",
    "Binds the variables of the lambda list to the parts of the list the expression gives.",
  ],
  documentation: [
    "(object type)",
    "The documentation string of a function, variable or type: `(documentation 'car 'function)`.",
  ],
  "ensure-generic-function": [
    "(name &key ...)",
    "Defines or changes the generic function of that name.",
  ],
  "find-class": ["(name &optional (errorp t) environment)", "The class of that name."],
  "find-restart": ["(name &optional condition)", "The innermost restart of that name, or nil."],
  "handler-bind": [
    "(((type handler)*) form*)",
    "Evaluates the forms. A condition of one of the types is given to its handler, a function, where it was signalled; if the handler returns, the search goes on.",
  ],
  "handler-case": [
    "(expression (type ([variable]) form*)*)",
    "Evaluates the expression. A condition of one of the types ends it, and the forms after the type give the value.",
  ],
  "ignore-errors": [
    "(&body forms)",
    "Evaluates the forms. An error ends them and gives nil and the condition.",
  ],
  "initialize-instance": [
    "(instance &rest initargs)",
    "Called by `make-instance` on the new object; an `:after` method sets it up.",
  ],
  "invoke-restart": [
    "(restart &rest arguments)",
    "Transfers control to a restart, given by itself or its name.",
  ],
  lambda: ["(lambda-list &body body)", "A function without a name."],
  "load-time-value": [
    "(form &optional read-only-p)",
    "Evaluates the form once, when the code is compiled or loaded.",
  ],
  "make-condition": ["(type &rest initargs)", "Makes a condition of the type."],
  "make-instance": [
    "(class &rest initargs)",
    "Makes an object of the class, whose slots the initargs fill: `(make-instance 'point :x 1)`.",
  ],
  "muffle-warning": ["(&optional condition)", "Invokes the restart of `warn` that prints nothing."],
  "next-method-p": ["()", "Whether there is a method for `call-next-method` to call."],
  "nth-value": ["(n form)", "The value number n, from 0, of those the form gives."],
  "print-object": [
    "(object stream)",
    "Prints an object. A method of your own says how those of a class look.",
  ],
  "print-unreadable-object": [
    "((object stream &key type identity) &body body)",
    "Prints `#<...>` around what the forms print.",
  ],
  "read-sequence": [
    "(sequence stream &key (start 0) end)",
    "Fills the sequence from the stream; gives the index of the first element not filled.",
  ],
  realp: ["(object)", "Whether the object is a real number: an integer, a ratio or a float."],
  "restart-bind": [
    "(((name function option*)*) form*)",
    "Evaluates the forms with restarts that call functions.",
  ],
  "restart-case": [
    "(expression (name (parameter*) form*)*)",
    "Evaluates the expression with the restarts given. One that is invoked ends it, and its forms give the value.",
  ],
  "row-major-aref": ["(array index)", "The element at the index, the array taken as one row."],
  signal: ["(datum &rest arguments)", "Signals a condition; gives nil if no handler takes it."],
  "slot-boundp": ["(instance slot-name)", "Whether the slot has a value."],
  "slot-exists-p": ["(object slot-name)", "Whether the object has a slot of that name."],
  "slot-makunbound": ["(instance slot-name)", "Takes the slot's value away."],
  "slot-value": ["(instance slot-name)", "The value of the slot; `setf` changes it."],
  warn: ["(datum &rest arguments)", "Prints a warning, and goes on."],
  "with-accessors": [
    "(((variable accessor)*) instance &body body)",
    "Lets the variables stand for calls of the accessors on the instance.",
  ],
  "with-simple-restart": [
    "((name control &rest arguments) &body body)",
    "Evaluates the forms with a restart that ends them and gives nil and t.",
  ],
  "with-slots": [
    "((slot*) instance &body body)",
    "Lets the names of the slots stand for their values in the instance.",
  ],
  "with-standard-io-syntax": [
    "(&body body)",
    "Evaluates the forms with the reader and the printer as the standard sets them.",
  ],
  "write-sequence": [
    "(sequence stream &key (start 0) end)",
    "Writes the elements of the sequence to the stream.",
  ],
};

const words = (await askWords(dir, driver)).map((word): Word => {
  const own = word.package === "COMMON-LISP" && isCalled(word) ? OWN[word.name] : undefined;
  return own ? { ...word, parameters: own[0] ?? word.parameters, documentation: own[1] } : word;
});
const names = new Set(words.filter((w) => w.package === "COMMON-LISP").map((w) => w.name));
if (names.size !== 978) throw new Error(`${names.size} names of Common Lisp, not 978`);
const lost = Object.keys(OWN).filter((name) => !names.has(name));
if (lost.length > 0) throw new Error(`no names of Common Lisp: ${lost.join(", ")}`);
// What only names something, such as `&rest', says nothing.
const told = words.filter((w) => w.kind !== "symbol");
writeFileSync(out, `${JSON.stringify(told)}\n`);
console.log(
  `${told.length} words, ${told.filter((w) => w.documentation === null).length} without documentation`,
);
