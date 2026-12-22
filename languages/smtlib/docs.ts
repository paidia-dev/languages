/**
 * What hover and completion say about SMT-LIB's own names: the commands, the functions and sorts
 * of its theories, and the common options. Z3's other commands describe themselves
 * (`Context.builtins`).
 */

export interface Doc {
  /** How it is written, or a function's sorts. */
  signature: string;
  summary: string;
}

const table = (rows: [string, string, string][]): Map<string, Doc> =>
  new Map(rows.map(([name, signature, summary]) => [name, { signature, summary }]));

export const COMMANDS = table([
  ["assert", "(assert term)", "Adds a Boolean term to the assertions a check-sat decides."],
  [
    "check-sat",
    "(check-sat)",
    "Decides the assertions: `sat` if some values make all of them true, `unsat` if none do, `unknown` if the solver cannot tell.",
  ],
  [
    "check-sat-assuming",
    "(check-sat-assuming (literal ...))",
    "A check-sat that also assumes these Boolean constants or their negations, for this check only.",
  ],
  ["declare-const", "(declare-const name sort)", "Declares a constant whose value is left open."],
  [
    "declare-fun",
    "(declare-fun name (sort ...) sort)",
    "Declares a function whose definition is left open; with no argument sorts, a constant.",
  ],
  [
    "declare-datatype",
    "(declare-datatype name ((constructor (selector sort) ...) ...))",
    "Declares a sort whose values are built by its constructors; `(_ is constructor)` tests which one built a value.",
  ],
  [
    "declare-datatypes",
    "(declare-datatypes ((name arity) ...) (constructors ...))",
    "Declares several datatypes at once, which may refer to each other.",
  ],
  ["declare-sort", "(declare-sort name arity)", "Declares a sort whose values are left open."],
  ["define-const", "(define-const name sort term)", "Names a term, with its sort."],
  [
    "define-fun",
    "(define-fun name ((parameter sort) ...) sort term)",
    "Defines a function by a term over its parameters. It cannot call itself.",
  ],
  [
    "define-fun-rec",
    "(define-fun-rec name ((parameter sort) ...) sort term)",
    "Defines a function that may call itself.",
  ],
  [
    "define-funs-rec",
    "(define-funs-rec ((name ((parameter sort) ...) sort) ...) (term ...))",
    "Defines functions that may call each other.",
  ],
  ["define-sort", "(define-sort name (parameter ...) sort)", "Names a sort."],
  ["echo", '(echo "text")', "Prints the text."],
  ["exit", "(exit)", "Ends the script."],
  ["get-assertions", "(get-assertions)", "Prints the assertions in force."],
  [
    "get-assignment",
    "(get-assignment)",
    "After `sat`, prints the value of each named Boolean term, `(! term :named name)`.",
  ],
  [
    "get-info",
    "(get-info :keyword)",
    "Prints a fact about the solver or the last check-sat, such as `:reason-unknown`.",
  ],
  ["get-model", "(get-model)", "After `sat`, prints values that make the assertions true."],
  ["get-option", "(get-option :option)", "Prints an option's value."],
  [
    "get-proof",
    "(get-proof)",
    "After `unsat`, prints a proof, in Z3's own format. Needs `(set-option :produce-proofs true)` at the start.",
  ],
  [
    "get-unsat-assumptions",
    "(get-unsat-assumptions)",
    "After an `unsat` check-sat-assuming, prints assumptions that already contradict the assertions. Needs `(set-option :produce-unsat-assumptions true)`.",
  ],
  [
    "get-unsat-core",
    "(get-unsat-core)",
    "After `unsat`, prints the names of assertions that already contradict each other; name one with `(! term :named name)`. Needs `(set-option :produce-unsat-cores true)`.",
  ],
  ["get-value", "(get-value (term ...))", "After `sat`, prints the terms' values in the model."],
  [
    "pop",
    "(pop n)",
    "Forgets what was declared and asserted since the matching push; `n` levels, 1 if absent.",
  ],
  ["push", "(push n)", "Opens a level that pop forgets; `n` levels, 1 if absent."],
  [
    "reset",
    "(reset)",
    "Starts again: no declarations, assertions or logic, and the options of SMT-LIB as at the start. Z3's own options, such as `:pp.decimal`, stay.",
  ],
  ["reset-assertions", "(reset-assertions)", "Removes every assertion and level."],
  [
    "set-info",
    "(set-info :keyword value)",
    "Records a fact about the script; `:status` says the expected answer.",
  ],
  [
    "set-logic",
    "(set-logic name)",
    "Says which theories the script uses, such as `QF_LIA` (linear integer arithmetic without quantifiers) or `ALL`. Without it Z3 allows everything it knows.",
  ],
  ["set-option", "(set-option :option value)", "Sets an option of the solver."],
]);

/** Written inside terms, not functions. */
export const BINDERS = table([
  ["let", "(let ((name term) ...) term)", "Names terms inside a term, all at once."],
  ["forall", "(forall ((name sort) ...) term)", "True if the term is true for all values."],
  ["exists", "(exists ((name sort) ...) term)", "True if the term is true for some values."],
  ["lambda", "(lambda ((name sort) ...) term)", "A function without a name; an array to Z3."],
  [
    "match",
    "(match term ((pattern term) ...))",
    "Takes a datatype's value apart by its constructor.",
  ],
  ["par", "(par (parameter ...) ...)", "A datatype's sort parameters."],
  [
    "as",
    "(as name sort)",
    "Says a name's sort where it is ambiguous, as in `(as nil (List Int))`.",
  ],
  ["_", "(_ name index ...)", "A name with indices, as in `(_ BitVec 8)` or `(_ extract 7 0)`."],
  ["!", "(! term :keyword value ...)", "A term with annotations, as `:named` or `:pattern`."],
]);

const chain = "May take more than two arguments.";
const bits = "(_ BitVec n)";
const binary = `${bits} ${bits} ${bits}`;
const compare = `${bits} ${bits} Bool`;

export const FUNCTIONS = table([
  ["true", "true Bool", "The Boolean true."],
  ["false", "false Bool", "The Boolean false."],
  ["not", "not Bool Bool", "Negation."],
  ["and", "and Bool Bool Bool", `Conjunction. ${chain}`],
  ["or", "or Bool Bool Bool", `Disjunction. ${chain}`],
  ["xor", "xor Bool Bool Bool", `Exclusive or. ${chain}`],
  ["=>", "=> Bool Bool Bool", "Implication, grouped to the right."],
  ["=", "= A A Bool", `Equality, of any sort. ${chain}`],
  ["distinct", "distinct A A Bool", `True if no two arguments are equal. ${chain}`],
  ["ite", "ite Bool A A A", "If the first argument is true, the second, else the third."],
  ["+", "+ Int Int Int", `Addition, of integers or reals. ${chain}`],
  ["-", "- Int Int Int", "Subtraction, or with one argument negation, of integers or reals."],
  ["*", "* Int Int Int", `Multiplication, of integers or reals. ${chain}`],
  ["/", "/ Real Real Real", "Division of reals. By zero, any value."],
  ["div", "div Int Int Int", "Integer division; the remainder `mod` is never negative."],
  ["mod", "mod Int Int Int", "The remainder of `div`, from 0 up to the divisor's absolute value."],
  ["abs", "abs Int Int", "Absolute value."],
  ["<", "< Int Int Bool", `Less than, of integers or reals. ${chain}`],
  ["<=", "<= Int Int Bool", `Less than or equal, of integers or reals. ${chain}`],
  [">", "> Int Int Bool", `Greater than, of integers or reals. ${chain}`],
  [">=", ">= Int Int Bool", `Greater than or equal, of integers or reals. ${chain}`],
  ["divisible", "(_ divisible n) Int Bool", "True if the integer is a multiple of n."],
  ["to_real", "to_real Int Real", "The integer as a real."],
  ["to_int", "to_int Real Int", "The largest integer that is not above the real."],
  ["is_int", "is_int Real Bool", "True if the real is an integer."],
  ["select", "select (Array I E) I E", "The array's element at an index."],
  ["store", "store (Array I E) I E (Array I E)", "The array with another element at an index."],
  [
    "concat",
    "concat (_ BitVec m) (_ BitVec n) (_ BitVec m+n)",
    "The bits of both, the first ones higher.",
  ],
  [
    "extract",
    "(_ extract i j) (_ BitVec n) (_ BitVec i-j+1)",
    "The bits from i down to j, counted from 0 at the lowest.",
  ],
  ["repeat", "(_ repeat i) (_ BitVec n) (_ BitVec i*n)", "The bits i times over."],
  [
    "zero_extend",
    "(_ zero_extend i) (_ BitVec n) (_ BitVec n+i)",
    "i more bits on top, all 0: the same unsigned number.",
  ],
  [
    "sign_extend",
    "(_ sign_extend i) (_ BitVec n) (_ BitVec n+i)",
    "i more bits on top, copies of the sign: the same signed number.",
  ],
  [
    "rotate_left",
    `(_ rotate_left i) ${bits} ${bits}`,
    "The bits moved up by i places, around the end.",
  ],
  [
    "rotate_right",
    `(_ rotate_right i) ${bits} ${bits}`,
    "The bits moved down by i places, around the end.",
  ],
  ["bvnot", `bvnot ${bits} ${bits}`, "Each bit negated."],
  ["bvand", `bvand ${binary}`, `And, bit by bit. ${chain}`],
  ["bvor", `bvor ${binary}`, `Or, bit by bit. ${chain}`],
  ["bvxor", `bvxor ${binary}`, `Exclusive or, bit by bit. ${chain}`],
  ["bvnand", `bvnand ${binary}`, "The negation of bvand."],
  ["bvnor", `bvnor ${binary}`, "The negation of bvor."],
  ["bvxnor", `bvxnor ${binary}`, "The negation of bvxor."],
  ["bvneg", `bvneg ${bits} ${bits}`, "Negation in two's complement."],
  ["bvadd", `bvadd ${binary}`, `Addition, wrapping around. ${chain}`],
  ["bvsub", `bvsub ${binary}`, "Subtraction, wrapping around."],
  ["bvmul", `bvmul ${binary}`, `Multiplication, wrapping around. ${chain}`],
  ["bvudiv", `bvudiv ${binary}`, "Unsigned division. By zero, all bits 1."],
  [
    "bvurem",
    `bvurem ${binary}`,
    "The remainder of unsigned division. By zero, the first argument.",
  ],
  ["bvsdiv", `bvsdiv ${binary}`, "Signed division, rounded towards zero."],
  ["bvsrem", `bvsrem ${binary}`, "The remainder of signed division, with the dividend's sign."],
  ["bvsmod", `bvsmod ${binary}`, "The remainder of signed division, with the divisor's sign."],
  ["bvshl", `bvshl ${binary}`, "The bits moved up, 0 below."],
  ["bvlshr", `bvlshr ${binary}`, "The bits moved down, 0 above."],
  ["bvashr", `bvashr ${binary}`, "The bits moved down, copies of the sign above."],
  ["bvcomp", `bvcomp ${bits} ${bits} (_ BitVec 1)`, "#b1 if both are equal, else #b0."],
  ["bvult", `bvult ${compare}`, "Unsigned less than."],
  ["bvule", `bvule ${compare}`, "Unsigned less than or equal."],
  ["bvugt", `bvugt ${compare}`, "Unsigned greater than."],
  ["bvuge", `bvuge ${compare}`, "Unsigned greater than or equal."],
  ["bvslt", `bvslt ${compare}`, "Signed less than."],
  ["bvsle", `bvsle ${compare}`, "Signed less than or equal."],
  ["bvsgt", `bvsgt ${compare}`, "Signed greater than."],
  ["bvsge", `bvsge ${compare}`, "Signed greater than or equal."],
  ["bvnego", `bvnego ${bits} Bool`, "True if the signed negation overflows."],
  ["bvuaddo", `bvuaddo ${compare}`, "True if the unsigned addition overflows."],
  ["bvsaddo", `bvsaddo ${compare}`, "True if the signed addition overflows."],
  ["bvumulo", `bvumulo ${compare}`, "True if the unsigned multiplication overflows."],
  ["bvsmulo", `bvsmulo ${compare}`, "True if the signed multiplication overflows."],
  ["ubv_to_int", `ubv_to_int ${bits} Int`, "The unsigned number the bits stand for."],
  ["sbv_to_int", `sbv_to_int ${bits} Int`, "The signed number the bits stand for."],
  ["int_to_bv", `(_ int_to_bv n) Int ${bits}`, "The integer's lowest n bits."],
  ["str.++", "str.++ String String String", `Joins strings. ${chain}`],
  ["str.len", "str.len String Int", "The number of characters."],
  [
    "str.at",
    "str.at String Int String",
    "The character at a position, counted from 0; empty outside the string.",
  ],
  ["str.substr", "str.substr String Int Int String", "The part from a position, of a length."],
  [
    "str.prefixof",
    "str.prefixof String String Bool",
    "True if the second string starts with the first.",
  ],
  [
    "str.suffixof",
    "str.suffixof String String Bool",
    "True if the second string ends with the first.",
  ],
  [
    "str.contains",
    "str.contains String String Bool",
    "True if the first string contains the second.",
  ],
  [
    "str.indexof",
    "str.indexof String String Int Int",
    "Where the second string starts in the first, from a position on; -1 if nowhere.",
  ],
  [
    "str.replace",
    "str.replace String String String String",
    "The first occurrence of the second string replaced by the third.",
  ],
  [
    "str.replace_all",
    "str.replace_all String String String String",
    "Every occurrence of the second string replaced by the third.",
  ],
  ["str.<", "str.< String String Bool", "Before, in the order of a dictionary."],
  ["str.<=", "str.<= String String Bool", "Before or equal, in the order of a dictionary."],
  ["str.to_int", "str.to_int String Int", "The number the digits write; -1 if it is not one."],
  ["str.from_int", "str.from_int Int String", "The digits of a number; empty if it is negative."],
  ["str.to_re", "str.to_re String RegLan", "The language of this one string."],
  ["str.in_re", "str.in_re String RegLan Bool", "True if the string is in the regular language."],
  ["re.++", "re.++ RegLan RegLan RegLan", `One language followed by another. ${chain}`],
  ["re.union", "re.union RegLan RegLan RegLan", `The strings in either. ${chain}`],
  ["re.inter", "re.inter RegLan RegLan RegLan", `The strings in both. ${chain}`],
  ["re.*", "re.* RegLan RegLan", "Any number of times, also none."],
  ["re.+", "re.+ RegLan RegLan", "One time or more."],
  ["re.opt", "re.opt RegLan RegLan", "Once or not at all."],
  ["re.range", "re.range String String RegLan", "The characters from one to another."],
  ["re.comp", "re.comp RegLan RegLan", "The strings that are not in it."],
  ["re.all", "re.all RegLan", "Every string."],
  ["re.allchar", "re.allchar RegLan", "Every string of one character."],
  ["re.none", "re.none RegLan", "No string."],
]);

export const SORTS = table([
  ["Bool", "Bool", "The truth values."],
  ["Int", "Int", "The integers, unbounded."],
  ["Real", "Real", "The real numbers, exact."],
  ["BitVec", "(_ BitVec n)", "Vectors of n bits, written `#b0101` or `#x5`."],
  ["Array", "(Array I E)", "Arrays: an element of sort E for each index of sort I."],
  ["String", "String", "Strings of characters; `\\u{e9}` writes one by its code."],
  ["RegLan", "RegLan", "Regular languages over strings."],
  ["Seq", "(Seq E)", "Finite sequences of elements of sort E. An extension of Z3."],
  [
    "FloatingPoint",
    "(_ FloatingPoint eb sb)",
    "IEEE 754 numbers with eb bits of exponent and sb of significand.",
  ],
  ["Float32", "Float32", "IEEE 754 single precision."],
  ["Float64", "Float64", "IEEE 754 double precision."],
  ["RoundingMode", "RoundingMode", "How a floating-point operation rounds."],
]);

export const KEYWORDS = table([
  [":named", "(! term :named name)", "Names a term: for an unsat core, or to use it again."],
  [
    ":pattern",
    "(! term :pattern (term ...))",
    "Terms that tell the solver when to use a quantifier.",
  ],
  [
    ":produce-models",
    "(set-option :produce-models true)",
    "Allows get-model and get-value. On in Z3.",
  ],
  [":produce-unsat-cores", "(set-option :produce-unsat-cores true)", "Allows get-unsat-core."],
  [
    ":produce-unsat-assumptions",
    "(set-option :produce-unsat-assumptions true)",
    "Allows get-unsat-assumptions.",
  ],
  [":produce-proofs", "(set-option :produce-proofs true)", "Allows get-proof."],
  [":produce-assertions", "(set-option :produce-assertions true)", "Allows get-assertions."],
  [":produce-assignments", "(set-option :produce-assignments true)", "Allows get-assignment."],
  [
    ":print-success",
    "(set-option :print-success true)",
    "Prints `success` after each command that has no answer.",
  ],
  [
    ":global-declarations",
    "(set-option :global-declarations true)",
    "Keeps declarations when pop leaves their level.",
  ],
  [":random-seed", "(set-option :random-seed 1)", "The seed of the solver's random choices."],
  [
    ":reproducible-resource-limit",
    "(set-option :reproducible-resource-limit 1000000)",
    "Ends a check-sat after this many steps of work.",
  ],
  [
    ":timeout",
    "(set-option :timeout 1000)",
    "Ends a check-sat after this many milliseconds. An option of Z3.",
  ],
  [
    ":status",
    "(set-info :status sat)",
    "The answer the script expects; Z3 reports another as an error.",
  ],
  [":reason-unknown", "(get-info :reason-unknown)", "Why the last check-sat gave `unknown`."],
  [":version", "(get-info :version)", "The solver's version."],
  [":name", "(get-info :name)", "The solver's name."],
]);

/** The documentation of a name in a term, or of a command, an option or an annotation. */
export const docOf = (name: string): Doc | undefined =>
  FUNCTIONS.get(name) ?? BINDERS.get(name) ?? SORTS.get(name) ?? KEYWORDS.get(name);
