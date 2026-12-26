/**
 * The names of R7RS-small and of the miniKanren library (`libraries/`) with
 * their signatures: what hover shows and completion offers. One line per
 * name, a signature in the report's notation and a short description,
 * grouped by library.
 */

export interface Standard {
  name: string;
  /** `(car pair)` for a procedure or syntax, the bare name for a keyword or constant. */
  signature: string;
  description: string;
  library: string;
  /** `syntax` (a keyword of the language), `procedure` or `constant`. */
  kind: "syntax" | "procedure" | "constant";
}

const LIBRARIES: Record<string, string> = {
  "(scheme base)": `
(define variable expr) | binds a variable at the top level or in a body
(define (name . formals) body ...) | defines a procedure
(define-values formals expr) | binds the values of expr
(define-record-type name (constructor field ...) predicate (field accessor [modifier]) ...) | defines a record type
(define-syntax keyword transformer) | binds a keyword to a macro
(lambda formals body ...) | a procedure
(if test consequent [alternate]) | conditional
(cond clause ...) | multi-way conditional; a clause is (test expr ...), (test => proc) or (else expr ...)
(case key clause ...) | selects a clause by eqv?-comparing key with data
(and test ...) | the first false value, or the last
(or test ...) | the first true value, or false
(when test body ...) | runs body if test is true
(unless test body ...) | runs body if test is false
(let [name] ((var init) ...) body ...) | local bindings; with a name, a loop
(let* ((var init) ...) body ...) | sequential local bindings
(letrec ((var init) ...) body ...) | mutually recursive bindings
(letrec* ((var init) ...) body ...) | sequential recursive bindings
(let-values (((formals) init) ...) body ...) | binds multiple values
(let*-values (((formals) init) ...) body ...) | sequential let-values
(let-syntax ((keyword transformer) ...) body ...) | local macros
(letrec-syntax ((keyword transformer) ...) body ...) | recursive local macros
(do ((var init [step]) ...) (test expr ...) body ...) | iteration
(begin expr ...) | sequencing
(set! variable expr) | assigns a variable
(quote datum) | the datum itself, unevaluated; written 'datum
(quasiquote template) | a template with unquote and unquote-splicing; written \`template
(unquote expr) | inside quasiquote: the value of expr; written ,expr
(unquote-splicing expr) | inside quasiquote: the elements of the list expr; written ,@expr
(guard (var clause ...) body ...) | catches a raised object
(parameterize ((param value) ...) body ...) | binds parameters dynamically
(syntax-rules (literal ...) (pattern template) ...) | a pattern-based macro transformer
(syntax-error message arg ...) | a macro-expansion error
(include filename ...) | inserts the contents of files
(include-ci filename ...) | inserts files, ignoring case
(cond-expand clause ...) | expands by feature
(import import-set ...) | imports libraries
else | the final clause of cond, case, and cond-expand
=> | in a cond or case clause: calls a procedure with the test value
... | in a syntax-rules pattern: repeats the previous pattern
_ | in a syntax-rules pattern: matches anything
(eq? obj1 obj2) | true if the objects are the same object
(eqv? obj1 obj2) | true if the objects are equivalent
(equal? obj1 obj2) | true if the objects have the same structure
(not obj) | true if obj is false
(boolean? obj) | true if obj is #t or #f
(boolean=? b1 b2 b3 ...) | true if all booleans are equal
(pair? obj) | true if obj is a pair
(cons a b) | a new pair
(car pair) | the first element of a pair
(cdr pair) | the second element of a pair
(set-car! pair obj) | replaces the car of a pair
(set-cdr! pair obj) | replaces the cdr of a pair
(caar pair) | (car (car pair))
(cadr pair) | (car (cdr pair))
(cdar pair) | (cdr (car pair))
(cddr pair) | (cdr (cdr pair))
(null? obj) | true if obj is the empty list
(list? obj) | true if obj is a proper list
(list obj ...) | a new list of the arguments
(make-list k [fill]) | a list of k elements
(length list) | the number of elements of a list
(append list ...) | the concatenation of lists; the last may be any object
(reverse list) | a list in reverse order
(list-tail list k) | the list after its first k elements
(list-ref list k) | the kth element of a list
(list-set! list k obj) | replaces the kth element of a list
(list-copy obj) | a copy of the spine of a list
(memq obj list) | the first sublist whose car is eq? to obj, or #f
(memv obj list) | the first sublist whose car is eqv? to obj, or #f
(member obj list [compare]) | the first sublist whose car is equal? to obj, or #f
(assq obj alist) | the first pair in alist whose car is eq? to obj, or #f
(assv obj alist) | the first pair in alist whose car is eqv? to obj, or #f
(assoc obj alist [compare]) | the first pair in alist whose car is equal? to obj, or #f
(symbol? obj) | true if obj is a symbol
(symbol=? s1 s2 s3 ...) | true if all symbols are equal
(symbol->string symbol) | the name of a symbol as a string
(string->symbol string) | the symbol with the given name
(number? obj) | true if obj is a number
(complex? obj) | true if obj is a complex number
(real? obj) | true if obj is a real number
(rational? obj) | true if obj is a rational number
(integer? obj) | true if obj is an integer
(exact? z) | true if z is exact
(inexact? z) | true if z is inexact
(exact-integer? obj) | true if obj is an exact integer
(= z1 z2 z3 ...) | true if all numbers are equal
(< x1 x2 x3 ...) | true if the numbers are strictly increasing
(> x1 x2 x3 ...) | true if the numbers are strictly decreasing
(<= x1 x2 x3 ...) | true if the numbers are non-decreasing
(>= x1 x2 x3 ...) | true if the numbers are non-increasing
(zero? z) | true if z is zero
(positive? x) | true if x is greater than zero
(negative? x) | true if x is less than zero
(odd? n) | true if n is odd
(even? n) | true if n is even
(max x1 x2 ...) | the largest argument
(min x1 x2 ...) | the smallest argument
(+ z ...) | the sum
(* z ...) | the product
(- z1 z2 ...) | the difference, or the negation of one argument
(/ z1 z2 ...) | the quotient, or the reciprocal of one argument
(abs x) | the absolute value
(floor/ n1 n2) | floor quotient and remainder, as two values
(floor-quotient n1 n2) | the floor of n1 / n2
(floor-remainder n1 n2) | n1 - n2 * (floor-quotient n1 n2)
(truncate/ n1 n2) | truncated quotient and remainder, as two values
(truncate-quotient n1 n2) | n1 / n2 truncated toward zero
(truncate-remainder n1 n2) | n1 - n2 * (truncate-quotient n1 n2)
(quotient n1 n2) | same as truncate-quotient
(remainder n1 n2) | same as truncate-remainder
(modulo n1 n2) | same as floor-remainder
(gcd n ...) | the greatest common divisor
(lcm n ...) | the least common multiple
(numerator q) | the numerator of a rational
(denominator q) | the denominator of a rational
(floor x) | the largest integer not greater than x
(ceiling x) | the smallest integer not less than x
(truncate x) | the integer closest to x toward zero
(round x) | the closest integer to x, rounding to even
(rationalize x y) | the simplest rational within y of x
(exact-integer-sqrt k) | the integer square root and the remainder, as two values
(expt z1 z2) | z1 to the power z2
(square z) | z times z
(exact z) | an exact number equal to z
(inexact z) | an inexact number equal to z
(number->string z [radix]) | the number as a string
(string->number string [radix]) | the number a string denotes, or #f
(char? obj) | true if obj is a character
(char=? c1 c2 c3 ...) | true if the characters are equal
(char<? c1 c2 c3 ...) | true if the characters are increasing
(char>? c1 c2 c3 ...) | true if the characters are decreasing
(char<=? c1 c2 c3 ...) | true if the characters are non-decreasing
(char>=? c1 c2 c3 ...) | true if the characters are non-increasing
(char->integer char) | the code point of a character
(integer->char n) | the character with a code point
(string? obj) | true if obj is a string
(make-string k [char]) | a string of k characters
(string char ...) | a string of the characters
(string-length string) | the number of characters
(string-ref string k) | the kth character
(string-set! string k char) | replaces the kth character
(string=? s1 s2 s3 ...) | true if the strings are equal
(string<? s1 s2 s3 ...) | true if the strings are increasing
(string>? s1 s2 s3 ...) | true if the strings are decreasing
(string<=? s1 s2 s3 ...) | true if the strings are non-decreasing
(string>=? s1 s2 s3 ...) | true if the strings are non-increasing
(substring string start [end]) | the characters from start to end
(string-append string ...) | the concatenation of strings
(string->list string [start [end]]) | the characters as a list
(list->string list) | a string of the characters in a list
(string-copy string [start [end]]) | a copy of a string
(string-copy! to at from [start [end]]) | copies characters into a string
(string-fill! string fill [start [end]]) | fills a string with a character
(string-map proc string1 string2 ...) | a string of the results of proc on the characters
(string-for-each proc string1 string2 ...) | calls proc on the characters
(vector? obj) | true if obj is a vector
(make-vector k [fill]) | a vector of k elements
(vector obj ...) | a vector of the arguments
(vector-length vector) | the number of elements
(vector-ref vector k) | the kth element
(vector-set! vector k obj) | replaces the kth element
(vector->list vector [start [end]]) | the elements as a list
(list->vector list) | a vector of the elements of a list
(vector->string vector [start [end]]) | a string of a vector of characters
(string->vector string [start [end]]) | a vector of the characters of a string
(vector-copy vector [start [end]]) | a copy of a vector
(vector-copy! to at from [start [end]]) | copies elements into a vector
(vector-append vector ...) | the concatenation of vectors
(vector-fill! vector fill [start [end]]) | fills a vector
(vector-map proc vector1 vector2 ...) | a vector of the results of proc on the elements
(vector-for-each proc vector1 vector2 ...) | calls proc on the elements
(bytevector? obj) | true if obj is a bytevector
(make-bytevector k [byte]) | a bytevector of k bytes
(bytevector byte ...) | a bytevector of the arguments
(bytevector-length bytevector) | the number of bytes
(bytevector-u8-ref bytevector k) | the kth byte
(bytevector-u8-set! bytevector k byte) | replaces the kth byte
(bytevector-copy bytevector [start [end]]) | a copy of a bytevector
(bytevector-copy! to at from [start [end]]) | copies bytes into a bytevector
(bytevector-append bytevector ...) | the concatenation of bytevectors
(utf8->string bytevector [start [end]]) | decodes UTF-8
(string->utf8 string [start [end]]) | encodes as UTF-8
(procedure? obj) | true if obj is a procedure
(apply proc arg1 ... args) | calls proc with the arguments, the last being a list
(map proc list1 list2 ...) | a list of the results of proc on the elements
(for-each proc list1 list2 ...) | calls proc on the elements, in order
(call-with-current-continuation proc) | calls proc with the current continuation
(call/cc proc) | calls proc with the current continuation
(values obj ...) | returns multiple values
(call-with-values producer consumer) | calls consumer with the values of producer
(dynamic-wind before thunk after) | calls thunk, with before and after on every entry and exit
(make-parameter init [converter]) | a parameter object
(with-exception-handler handler thunk) | calls thunk with handler installed
(raise obj) | raises obj; the handler must not return
(raise-continuable obj) | raises obj; the handler's value is returned
(error message obj ...) | raises an error object
(error-object? obj) | true if obj was made by error
(error-object-message error) | the message of an error object
(error-object-irritants error) | the irritants of an error object
(read-error? obj) | true if obj is a read error
(file-error? obj) | true if obj is a file error
(input-port? obj) | true if obj is an input port
(output-port? obj) | true if obj is an output port
(textual-port? obj) | true if obj is a textual port
(binary-port? obj) | true if obj is a binary port
(port? obj) | true if obj is a port
(input-port-open? port) | true if an input port is open
(output-port-open? port) | true if an output port is open
(current-input-port) | the default input port
(current-output-port) | the default output port
(current-error-port) | the default error port
(close-port port) | closes a port
(close-input-port port) | closes an input port
(close-output-port port) | closes an output port
(call-with-port port proc) | calls proc with port, then closes it
(open-input-string string) | an input port reading a string
(open-output-string) | an output port collecting a string
(get-output-string port) | the string collected by an output port
(open-input-bytevector bytevector) | an input port reading a bytevector
(open-output-bytevector) | an output port collecting a bytevector
(get-output-bytevector port) | the bytevector collected by an output port
(read-char [port]) | reads a character
(peek-char [port]) | the next character, without reading it
(read-line [port]) | reads a line
(eof-object? obj) | true if obj is the end-of-file object
(eof-object) | the end-of-file object
(char-ready? [port]) | true if a character can be read
(read-string k [port]) | reads up to k characters
(read-u8 [port]) | reads a byte
(peek-u8 [port]) | the next byte, without reading it
(u8-ready? [port]) | true if a byte can be read
(read-bytevector k [port]) | reads up to k bytes
(read-bytevector! bytevector [port [start [end]]]) | reads bytes into a bytevector
(newline [port]) | writes a line break
(write-char char [port]) | writes a character
(write-string string [port [start [end]]]) | writes a string
(write-u8 byte [port]) | writes a byte
(write-bytevector bytevector [port [start [end]]]) | writes a bytevector
(flush-output-port [port]) | flushes an output port
(features) | the list of feature identifiers
`,
  "(scheme write)": `
(display obj [port]) | writes obj for people: strings and characters without quotes
(write obj [port]) | writes obj so that it can be read back
(write-shared obj [port]) | writes obj with datum labels for shared structure
(write-simple obj [port]) | writes obj without datum labels
`,
  "(scheme char)": `
(char-alphabetic? char) | true if a character is a letter
(char-numeric? char) | true if a character is a digit
(char-whitespace? char) | true if a character is white space
(char-upper-case? char) | true if a character is upper case
(char-lower-case? char) | true if a character is lower case
(digit-value char) | the digit a character stands for, or #f
(char-upcase char) | the upper-case version of a character
(char-downcase char) | the lower-case version of a character
(char-foldcase char) | the case-folded version of a character
(string-upcase string) | the string in upper case
(string-downcase string) | the string in lower case
(string-foldcase string) | the string case-folded
(char-ci=? c1 c2 c3 ...) | char=? ignoring case
(char-ci<? c1 c2 c3 ...) | char<? ignoring case
(char-ci>? c1 c2 c3 ...) | char>? ignoring case
(char-ci<=? c1 c2 c3 ...) | char<=? ignoring case
(char-ci>=? c1 c2 c3 ...) | char>=? ignoring case
(string-ci=? s1 s2 s3 ...) | string=? ignoring case
(string-ci<? s1 s2 s3 ...) | string<? ignoring case
(string-ci>? s1 s2 s3 ...) | string>? ignoring case
(string-ci<=? s1 s2 s3 ...) | string<=? ignoring case
(string-ci>=? s1 s2 s3 ...) | string>=? ignoring case
`,
  "(scheme inexact)": `
(finite? z) | true if z is neither infinite nor a NaN
(infinite? z) | true if z is infinite
(nan? z) | true if z is a NaN
(exp z) | e to the power z
(log z1 [z2]) | the natural logarithm, or the logarithm to base z2
(sin z) | the sine
(cos z) | the cosine
(tan z) | the tangent
(asin z) | the arc sine
(acos z) | the arc cosine
(atan z1 [z2]) | the arc tangent, of z1 / z2 if two arguments
(sqrt z) | the square root
`,
  "(scheme complex)": `
(make-rectangular x y) | the complex number x + yi
(make-polar magnitude angle) | the complex number with that magnitude and angle
(real-part z) | the real part
(imag-part z) | the imaginary part
(magnitude z) | the magnitude
(angle z) | the angle
`,
  "(scheme cxr)": `
(caaar pair) | (car (car (car pair)))
(caadr pair) | (car (car (cdr pair)))
(cadar pair) | (car (cdr (car pair)))
(caddr pair) | (car (cdr (cdr pair)))
(cdaar pair) | (cdr (car (car pair)))
(cdadr pair) | (cdr (car (cdr pair)))
(cddar pair) | (cdr (cdr (car pair)))
(cdddr pair) | (cdr (cdr (cdr pair)))
(cadddr pair) | (car (cdr (cdr (cdr pair))))
(cddddr pair) | (cdr (cdr (cdr (cdr pair))))
(caaaar pair) | (car (car (car (car pair))))
(caaadr pair) | (car (car (car (cdr pair))))
(caadar pair) | (car (car (cdr (car pair))))
(caaddr pair) | (car (car (cdr (cdr pair))))
(cadaar pair) | (car (cdr (car (car pair))))
(cadadr pair) | (car (cdr (car (cdr pair))))
(caddar pair) | (car (cdr (cdr (car pair))))
(cdaaar pair) | (cdr (car (car (car pair))))
(cdaadr pair) | (cdr (car (car (cdr pair))))
(cdadar pair) | (cdr (car (cdr (car pair))))
(cdaddr pair) | (cdr (car (cdr (cdr pair))))
(cddaar pair) | (cdr (cdr (car (car pair))))
(cddadr pair) | (cdr (cdr (car (cdr pair))))
(cdddar pair) | (cdr (cdr (cdr (car pair))))
`,
  "(scheme case-lambda)": `
(case-lambda (formals body ...) ...) | a procedure that dispatches on its argument count
`,
  "(scheme lazy)": `
(delay expr) | a promise for expr
(delay-force expr) | a promise that forces the promise expr evaluates to, iteratively
(make-promise obj) | a promise that is already forced with obj
(promise? obj) | true if obj is a promise
(force promise) | the value of a promise
`,
  "(scheme eval)": `
(eval expr environment) | evaluates expr in an environment
(environment import-set ...) | an environment of the imported libraries
`,
  "(scheme repl)": `
(interaction-environment) | the environment of the program
`,
  "(scheme read)": `
(read [port]) | reads a datum
`,
  "(scheme file)": `
(open-input-file filename) | an input port for a file
(open-output-file filename) | an output port for a file
(open-binary-input-file filename) | a binary input port for a file
(open-binary-output-file filename) | a binary output port for a file
(call-with-input-file filename proc) | calls proc with an input port for a file
(call-with-output-file filename proc) | calls proc with an output port for a file
(with-input-from-file filename thunk) | calls thunk with a file as the input
(with-output-to-file filename thunk) | calls thunk with a file as the output
(file-exists? filename) | true if a file exists
(delete-file filename) | deletes a file
`,
  "(scheme load)": `
(load filename [environment]) | evaluates the forms of a file
`,
  "(scheme process-context)": `
(command-line) | the command line, as a list of strings
(exit [obj]) | ends the program, running the outstanding after thunks
(emergency-exit [obj]) | ends the program without running the outstanding after thunks
(get-environment-variable name) | the value of an environment variable, or #f
(get-environment-variables) | an association list of the environment
`,
  "(scheme time)": `
(current-second) | the current time in seconds, as an inexact number
(current-jiffy) | the current time in jiffies
(jiffies-per-second) | the number of jiffies in a second
`,
  "(faster-minikanren)": `
(run n (q ...) goal ...) | the first n answers for q, a list; what is not known in one is _.0, _.1 and so on
(run* (q ...) goal ...) | every answer for q; does not end if there are endlessly many
(defrel (name arg ...) goal ...) | defines a relation, a procedure that gives a goal
(fresh (x ...) goal ...) | a goal: all of the goals, with new logic variables
(conde (goal ...) ...) | a goal: the goals of any one clause
(== u v) | a goal: the two terms are equal
(=/= u v) | a goal: the two terms are never equal
(symbolo u) | a goal: the term is a symbol
(numbero u) | a goal: the term is a number
(stringo u) | a goal: the term is a string
(absento u v) | a goal: the term u is nowhere in the term v
(project (x ...) goal ...) | a goal: the goals, with each x the value it has so far; it is not relational
succeed | the goal that always holds
fail | the goal that never holds
`,
  "(faster-minikanren numbers)": `
(build-num n) | the number n as this arithmetic has it: its binary digits, the lowest first
(zeroo n) | a goal: n is 0
(poso n) | a goal: n is above 0
(>1o n) | a goal: n is above 1
(pluso n m k) | a goal: n + m = k
(minuso n m k) | a goal: n - m = k
(*o n m p) | a goal: n * m = p
(/o n m q r) | a goal: n divided by m is q, with the remainder r
(expo b q n) | a goal: b to the power of q is n
(logo n b q r) | a goal: n = b to the power of q, plus r, with q as large as can be
(<o n m) | a goal: n < m
(<=o n m) | a goal: n <= m
(=lo n m) | a goal: n and m have as many digits
(<lo n m) | a goal: n has fewer digits than m
(<=lo n m) | a goal: n has no more digits than m
`,
};

function parse(): Standard[] {
  const result: Standard[] = [];
  for (const [library, block] of Object.entries(LIBRARIES)) {
    for (const line of block.split("\n")) {
      if (!line.trim()) continue;
      const bar = line.lastIndexOf(" | ");
      const signature = line.slice(0, bar);
      const description = line.slice(bar + 3);
      const name = signature.startsWith("(")
        ? (signature.slice(1).split(/[\s)]/)[0] as string)
        : signature;
      const procedure = signature.startsWith("(");
      result.push({
        name,
        signature,
        description,
        library,
        kind: !procedure ? "syntax" : SYNTAX.has(name) ? "syntax" : "procedure",
      });
    }
  }
  return result;
}

/** The keywords of the language that take a form of their own. */
const SYNTAX = new Set([
  "run",
  "run*",
  "defrel",
  "fresh",
  "conde",
  "project",
  "define",
  "define-values",
  "define-record-type",
  "define-syntax",
  "lambda",
  "if",
  "cond",
  "case",
  "and",
  "or",
  "when",
  "unless",
  "let",
  "let*",
  "letrec",
  "letrec*",
  "let-values",
  "let*-values",
  "let-syntax",
  "letrec-syntax",
  "do",
  "begin",
  "set!",
  "quote",
  "quasiquote",
  "unquote",
  "unquote-splicing",
  "guard",
  "parameterize",
  "case-lambda",
  "syntax-rules",
  "syntax-error",
  "include",
  "include-ci",
  "cond-expand",
  "import",
  "delay",
  "delay-force",
]);

/** Every name, with those of the libraries a site added (`learn`). */
export const STANDARD: Standard[] = [];

const byName = new Map<string, Standard[]>();

/** Adds the names of a site's libraries (`library.ts`) to those known here. */
export function learn(entries: readonly Standard[]): void {
  for (const entry of entries) {
    STANDARD.push(entry);
    byName.set(entry.name, [...(byName.get(entry.name) ?? []), entry]);
  }
}
learn(parse());

/**
 * What `name` is in `text`: of the libraries that have it there, the one added last, as a program
 * that imports one means its names.
 */
export const standard = (name: string, text: string): Standard | undefined =>
  byName.get(name)?.findLast((entry) => available(entry, text));

/** R7RS is always there; a name of another library is where the text names the library. */
export const available = (entry: Standard, text: string): boolean =>
  entry.library.startsWith("(scheme ") || text.includes(entry.library);

/** What to say of a name that nothing in the program defines, if a library has it. */
export function importHint(name: string): string | undefined {
  const [entry] = byName.get(name) ?? [];
  return entry && `(import ${entry.library}) defines ${name}`;
}

/** Whether a library has `name` as syntax. */
export const isSyntax = (name: string): boolean =>
  byName.get(name)?.some((entry) => entry.kind === "syntax") ?? false;
