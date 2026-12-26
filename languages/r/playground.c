/*
 * R's own console loop for a page (engine.ts calls these functions).
 *
 *   pg_start    starts R as `Rscript' does, up to the point where it would read the program
 *   pg_library  loads a shared library, of which R does not know
 *   pg_open     takes the program and what is known of it
 *   pg_run      runs it and ends as `Rscript' does; it does not return: C's `exit' is thrown
 *   pg_call     calls a function of editor.R and gives its value, a string (the editor)
 *
 * The program is read by R's own loop (`run_Rmainloop'), statement by statement, as a file given to
 * Rscript is: what precedes a syntax error runs. This file only knows the line of each statement, and
 * finds from it the line of an error or a warning (`pg_message', called by _r/r-page.patch). What it
 * finds goes to the descriptor 3 as lines of text, never to the program's output.
 *
 * The functions `__wrap_<f>' stand for R's own <f>, which is then `__real_<f>' (the linker's --wrap).
 */
#include <config.h>

/* The evaluator's contexts and the front end's functions, as R's own unix/system.c asks for them. */
#define R_USE_SIGNALS 1
#define R_INTERFACE_PTRS 1

#include <dlfcn.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include <Defn.h>
#include <Internal.h>
#include <IOStuff.h>
#include <Parse.h>
#include <Rinterface.h>
#include <Startup.h>

#include <emscripten.h>
#include <emscripten/stack.h>

extern int Rf_initialize_R(int ac, char **av);
extern void R_setStartTime(void);
extern void Rstd_CleanUp(SA_TYPE saveact, int status, int runLast);

static FILE *program;
/* The lines of the program that are read, where the statement that R reads or runs begins, and whether the
   next line begins another. */
static int lines_read, statement, fresh = 1;
/* The first and the last line of the reader's code: what is before and after is the page's hidden code. */
static int first_line, last_line;
static int syntax_error;
/* Whether the reader's input holds anything. */
static int has_input;
/* What `readline()' asks (r-page.patch). A read tells the page of a program that would have a line. */
int pg_has_input(void)
{
    char none;
    if (!has_input) (void) !read(STDIN_FILENO, &none, 1);
    return has_input;
}

/* A line of the report: `error 12 5 The message' with the message's line ends as \n. */
static void report(const char *kind, int line, int column, const char *text)
{
    static FILE *out;
    if (!out && !(out = fdopen(3, "w"))) return;
    fprintf(out, "%s %d %d ", kind, line, column);
    for (const char *p = text; *p; p++) {
	if (*p == '\n') fputs("\\n", out);
	else if (*p == '\\') fputs("\\\\", out);
	else putc(*p, out);
    }
    putc('\n', out);
    fflush(out);
}

/* R asks for a line: its loop for one of the program, the program itself (`scan()', `readline()', `stdin()',
   `browser()') for one of the reader's input. With no input `scan()' and `stdin()' go on in the program, as
   in Rscript; `readline()' then does not ask (r-page.patch). */
static int read_console(const char *prompt, unsigned char *buf, int len, int history)
{
    int reads_program = R_GlobalContext == R_ToplevelContext;
    FILE *from = reads_program || !has_input ? program : stdin;
    if (!from || !fgets((char *) buf, len, from)) return 0;
    size_t n = strlen((char *) buf);
    if (n >= 2 && buf[n - 1] == '\n' && buf[n - 2] == '\r') {
	buf[n - 2] = '\n';
	buf[--n] = '\0';
    }
    /* The last line may have no line end, and R wants one. */
    if (n > 0 && buf[n - 1] != '\n' && feof(from) && n + 1 < (size_t) len) {
	buf[n++] = '\n';
	buf[n] = '\0';
    }
    if (from == program && n > 0 && buf[n - 1] == '\n') lines_read++;
    return 1;
}

/* The environment of the source file of the first function or block in `expr', if it has any. */
static SEXP source_file(SEXP expr)
{
    if (TYPEOF(expr) != LANGSXP) return R_NilValue;
    SEXP file = getAttrib(expr, R_SrcfileSymbol);
    if (TYPEOF(file) == ENVSXP) return file;
    if (CAR(expr) == R_FunctionSymbol && length(expr) > 3 && TYPEOF(CADDDR(expr)) == INTSXP) {
	file = getAttrib(CADDDR(expr), R_SrcfileSymbol);
	if (TYPEOF(file) == ENVSXP) return file;
    }
    for (SEXP e = expr; TYPEOF(e) == LANGSXP || TYPEOF(e) == LISTSXP; e = CDR(e)) {
	file = source_file(CAR(e));
	if (file != R_NilValue) return file;
    }
    return R_NilValue;
}

static SEXP line_symbol(void)
{
    static SEXP symbol;
    if (!symbol) symbol = install(".playground.line");
    return symbol;
}

/* R's loop parses what it has of a statement, and parses it again to run it once it is whole (`gencode').
   Then R counts its lines from the statement's first; we note where that one is. */
SEXP __real_R_Parse1Buffer(IoBuffer *buffer, int gencode, ParseStatus *status);
SEXP __wrap_R_Parse1Buffer(IoBuffer *buffer, int gencode, ParseStatus *status)
{
    if (!gencode && fresh) {
	statement = lines_read < 1 ? 1 : lines_read;
    }
    SEXP expr = __real_R_Parse1Buffer(buffer, gencode, status);
    if (!gencode) {
	fresh = *status != PARSE_INCOMPLETE && *status != PARSE_EOF;
	syntax_error = *status == PARSE_ERROR;
    } else if (*status == PARSE_OK) {
	SEXP file = source_file(expr);
	if (file != R_NilValue) {
	    PROTECT(expr);
	    PROTECT(file);
	    defineVar(line_symbol(), ScalarInteger(statement), file);
	    UNPROTECT(2);
	}
    }
    return expr;
}

/* The line and column of `srcref' in the program, or 0 when it is of another source. */
static int program_line(SEXP srcref, int *column)
{
    if (TYPEOF(srcref) != INTSXP || LENGTH(srcref) < 6) return 0;
    SEXP file = getAttrib(srcref, R_SrcfileSymbol);
    if (TYPEOF(file) != ENVSXP) return 0;
    SEXP first = findVarInFrame(file, line_symbol());
    if (TYPEOF(first) != INTSXP || LENGTH(first) != 1) return 0;
    *column = INTEGER(srcref)[4];
    return INTEGER(first)[0] + INTEGER(srcref)[0] - 1;
}

/* R's loop prints the value of a statement, but the page's hidden code shows only what it prints itself. */
void __real_Rf_PrintValueEnv(SEXP value, SEXP env);
void __wrap_Rf_PrintValueEnv(SEXP value, SEXP env)
{
    int is_hidden = statement < first_line || statement > last_line;
    if (program && is_hidden && R_GlobalContext == R_ToplevelContext) return;
    __real_Rf_PrintValueEnv(value, env);
}

/* An error or a warning that nothing handles: its line is the innermost one of the program that runs. */
void pg_message(int error, const char *text)
{
    static int busy;
    if (busy || !program) return;
    busy = 1;
    int line = 0, column = 0;
    if (error && syntax_error) {
	line = statement + R_ParseError - 1;
	column = R_ParseErrorCol;
    } else if (error && !fresh) { /* the program ends within a statement */
	line = lines_read;
    } else {
	line = program_line(R_GetCurrentSrcref(NA_INTEGER), &column);
	int calls = 0;
	for (RCNTXT *c = R_GlobalContext; c; c = c->nextcontext)
	    if (c->callflag & CTXT_FUNCTION) calls++;
	for (int i = 0; !line && i <= calls; i++)
	    line = program_line(R_GetCurrentSrcref(i), &column);
	if (!line) {
	    line = statement;
	    column = 0;
	}
    }
    report(error ? "error" : "warning", line, column, text);
    busy = 0;
}

/* R writes a number with powers of ten of 128 bits, and those of Emscripten's C library hold 53. */
long double __real_powl(long double x, long double y);
long double __wrap_powl(long double x, long double y)
{
    int n = (int) y;
    return n == y ? __builtin_powil(x, n) : __real_powl(x, y);
}

/* R's own calls the shell's `rm'. Here the directory goes with this R. */
void __wrap_R_CleanTempDir(void) {}

/* Emscripten's C library has none; only `system()' would call it. */
int sigsuspend(const sigset_t *mask) { return -1; }

/* Calls that nest deep go on in another of the browser's stacks, each of which is small. eval.c
   (_r/r-wasm.patch) asks before each call whether the present one is full: whether R's own stack has grown
   below the address `full'. `deeper' is engine.ts's: it makes the next stack and calls `pg_apply' on it. */
typedef SEXP (*Evaluate)(SEXP, SEXP);
EM_JS(SEXP, deeper, (Evaluate evaluate, SEXP e, SEXP rho, uintptr_t start, int room), {
    throw new Error("no other stack");
});
static uintptr_t full;
static int room;

/* The present stack began at `start', and holds `bytes'. The last one that R's own stack leaves room for
   holds all that R allows (R_CStackLimit). */
EMSCRIPTEN_KEEPALIVE void pg_stack(uintptr_t start, int bytes)
{
    R_CStackStart = start;
    room = bytes;
    full = start - emscripten_stack_get_end() > (1 << 20) ? start - bytes : 0;
}

EMSCRIPTEN_KEEPALIVE SEXP pg_apply(Evaluate evaluate, SEXP e, SEXP rho, int bytes)
{
    pg_stack(emscripten_stack_get_current(), bytes);
    return evaluate(e, rho);
}

int pg_is_full(void) { return emscripten_stack_get_current() < full; }
SEXP pg_deeper(Evaluate evaluate, SEXP e, SEXP rho) { return deeper(evaluate, e, rho, R_CStackStart, room); }

/* `stack' is how much of each of the browser's stacks R may use: it then ends a recursion with an error of
   its own, before the browser ends R. */
EMSCRIPTEN_KEEPALIVE void pg_start(int stack)
{
    char *arguments[] = {"R", "--no-echo", "--no-restore", "--no-save"};
    R_running_as_main_program = 1;
    Rf_initialize_R(4, arguments);
    R_Interactive = FALSE;
    ptr_R_ReadConsole = read_console;
    R_CStackLimit = stack;
    setup_Rmainloop();
}

/* R finds it loaded when a program asks for it, and only then calls anything in it. */
EMSCRIPTEN_KEEPALIVE void pg_library(const char *path) { dlopen(path, RTLD_NOW | RTLD_LOCAL); }

static char **arguments;
static int argument_count;
EMSCRIPTEN_KEEPALIVE void pg_argument(const char *argument)
{
    arguments = realloc(arguments, (argument_count + 1) * sizeof(char *));
    arguments[argument_count++] = strdup(argument);
}

EMSCRIPTEN_KEEPALIVE void pg_open(const char *path, int first, int last, int input)
{
    first_line = first;
    last_line = last;
    R_set_command_line_arguments(argument_count, arguments);
    R_setStartTime();
    setvbuf(stdin, NULL, _IONBF, 0);
    has_input = input;
    program = fopen(path, "r");
    if (!program) exit(2);
}

/* `bytes' is how much the first stack holds before calls go on in another, 0 where there is no other. */
EMSCRIPTEN_KEEPALIVE void pg_run(int bytes)
{
    if (bytes) pg_stack(emscripten_stack_get_current(), bytes);
    run_Rmainloop();
}

EMSCRIPTEN_KEEPALIVE const char *pg_call(const char *name)
{
    static char *result;
    free(result);
    result = NULL;
    SEXP call = PROTECT(allocList(argument_count + 1));
    SET_TYPEOF(call, LANGSXP);
    SETCAR(call, install(name));
    SEXP rest = CDR(call);
    for (int i = 0; i < argument_count; i++, rest = CDR(rest)) {
	SETCAR(rest, ScalarString(mkCharCE(arguments[i], CE_UTF8)));
	free(arguments[i]);
    }
    argument_count = 0;
    int failed = 0;
    SEXP value = R_tryEvalSilent(call, R_GlobalEnv, &failed);
    if (!failed && TYPEOF(value) == STRSXP && LENGTH(value) == 1)
	result = strdup(translateCharUTF8(STRING_ELT(value, 0)));
    UNPROTECT(1);
    return result;
}
