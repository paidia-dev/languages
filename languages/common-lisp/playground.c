/*
 * What the package's workers call of ECL (driver.lisp is the Lisp side), and the few functions of
 * the C library that Emscripten has no answer for. Linked with ECL's own library by
 * modules/languages/_common-lisp/ecl.nix.
 */
#include <ecl/ecl.h>
#include <emscripten.h>
#include <emscripten/stack.h>
#include <errno.h>
#include <float.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>

/* A string to JavaScript, as `Module.told(what, text)`: Latin-1 or 32-bit characters. */
EM_JS(void, told, (const char *what, const void *text, int length, int wide), {
  let s = "";
  for (let i = 0; i < length; ) {
    const some = Math.min(length, i + 8192);
    s += String.fromCodePoint(...(wide ? HEAPU32.subarray((text >> 2) + i, (text >> 2) + some)
                                       : HEAPU8.subarray(text + i, text + some)));
    i = some;
  }
  Module["told"](UTF8ToString(what), s);
});

EM_JS(void, waiting, (), { Module["waiting"]?.(); });

/* The next line of the input: its length and its characters, for us to free. 0 is the end of the
 * input. It is ecl.ts's where the browser can switch between stacks, and so wait for the reader. */
EM_JS(ecl_character *, asked, (), { return 0; });

/* (tell "what" "text") */
static cl_object tell(cl_object what, cl_object text) {
  what = si_copy_to_simple_base_string(what);
  /* After what was printed before it. */
  fflush(stdout);
  fflush(stderr);
  if (ecl_t_of(text) == t_base_string)
    told((char *)what->base_string.self, text->base_string.self, text->base_string.fillp, 0);
  else
    told((char *)what->base_string.self, text->string.self, text->string.fillp, 1);
  ecl_return0(ecl_process_env());
}

/* (ask): the next line of the input, or nil. */
static cl_object ask(void) {
  cl_object line = ECL_NIL;
  /* The question is seen first. */
  fflush(stdout);
  fflush(stderr);
  ecl_character *given = asked();
  if (given) {
    line = ecl_alloc_simple_extended_string(given[0]);
    memcpy(line->string.self, given + 1, given[0] * sizeof(ecl_character));
    free(given);
  }
  ecl_return1(ecl_process_env(), line);
}

/*
 * (compiling): tells "macro" if ECL's compiler is inside more than 50 forms, which are then what has
 * filled a stack: with the name of the program's outermost macro that is there more than 50 times, if
 * there is one. The compiler binds a variable to each form while it is at it.
 */
static cl_object compiling(void) {
  cl_env_ptr env = ecl_process_env();
  ecl_bds_ptr first = env->bds_stack.org + 1, last = env->bds_stack.top;
  cl_object variable = ecl_make_symbol("*CURRENT-FORM*", "SI"), macro = ECL_NIL;
  int forms = 0;
  for (ecl_bds_ptr at = first; at <= last; at++) {
    if (at->symbol != variable || !CONSP(at->value)) continue;
    forms++;
    cl_object name = ECL_CONS_CAR(at->value);
    if (!Null(macro) || Null(name) || !ECL_SYMBOLP(name) ||
        name->symbol.hpack == cl_core.lisp_package || Null(cl_macro_function(1, name)))
      continue;
    int uses = 0;
    for (ecl_bds_ptr inner = at; inner <= last; inner++)
      uses += inner->symbol == variable && CONSP(inner->value) && ECL_CONS_CAR(inner->value) == name;
    if (uses > 50) macro = name;
  }
  if (forms > 50)
    tell(ecl_make_simple_base_string("macro", -1),
         Null(macro) ? ecl_make_simple_base_string("", -1) : macro->symbol.name);
  ecl_return0(env);
}

/* How far ECL's stack, which grows down, may go before a program is told that it is full. */
static char *lowest;

/* Boots ECL with a heap of so many bytes at most, and loads the driver from its folder. */
EMSCRIPTEN_KEEPALIVE void pg_boot(int heap) {
  static char *argv[] = { "ecl", NULL };
  /* Whole lines, or what a program flushes (`finish-output'). */
  setvbuf(stdout, NULL, _IOLBF, 1 << 16);
  setvbuf(stderr, NULL, _IOLBF, 1 << 12);
  ecl_set_option(ECL_OPT_HEAP_SIZE, heap);
  /* Room for what 10,000 calls bind and catch, and for a handler once the C stack is full. */
  ecl_set_option(ECL_OPT_FRAME_STACK_SIZE, 65536);
  ecl_set_option(ECL_OPT_BIND_STACK_SIZE, 65536);
  ecl_set_option(ECL_OPT_C_STACK_SAFETY_AREA, 512 * 1024);
  cl_boot(1, argv);
  lowest = ecl_process_env()->c_stack.limit;
  cl_make_package(3, ecl_make_simple_base_string("PLAYGROUND", -1), ecl_make_keyword("USE"),
                  ecl_list1(ecl_make_simple_base_string("COMMON-LISP", -1)));
  ecl_def_c_function(ecl_read_from_cstring("PLAYGROUND::TELL"), (cl_objectfn_fixed)tell, 2);
  ecl_def_c_function(ecl_read_from_cstring("PLAYGROUND::ASK"), (cl_objectfn_fixed)ask, 0);
  ecl_def_c_function(ecl_read_from_cstring("PLAYGROUND::COMPILING"), (cl_objectfn_fixed)compiling,
                     0);
  cl_eval(ecl_read_from_cstring("(load \"SYS:driver.lisp\" :verbose nil)"));
}

/* Calls a function of the driver with a string, given as so many characters of 32 bits: ECL's own
 * decoder of UTF-8 asks for more and more memory for a text of more than 4191 bytes. */
EMSCRIPTEN_KEEPALIVE void pg_call(const char *function, const ecl_character *text, int length) {
  cl_env_ptr env = ecl_process_env();
  volatile bool quits = 0;
  ECL_CATCH_ALL_BEGIN(env) {
    cl_object string = ecl_alloc_simple_extended_string(length);
    memcpy(string->string.self, text, length * sizeof(ecl_character));
    cl_funcall(2, ecl_read_from_cstring(function), string);
  } ECL_CATCH_ALL_IF_CAUGHT {
    /* `ext:quit' runs what waits to clean up, and arrives here. */
    quits = 1;
  } ECL_CATCH_ALL_END;
  if (quits) {
    cl_object code = ecl_symbol_value(ecl_make_symbol("*PROGRAM-EXIT-CODE*", "EXT"));
    cl_shutdown();
    exit(ECL_FIXNUMP(code) ? ecl_fixnum(code) : 0);
  }
  fflush(stdout);
  fflush(stderr);
}

/*
 * Calls go on in another of the browser's stacks when the present one holds `most' of them, where
 * the browser can switch between stacks: `deeper' is then ecl.ts's, which makes the stack and calls
 * `pg_apply' on it. The interpreter makes every call with `ecl_apply_from_stack_frame'.
 */
EM_JS(cl_object, deeper, (cl_object frame, cl_object called), { throw new Error("No other stack"); });
cl_object __real_ecl_apply_from_stack_frame(cl_object frame, cl_object function);
/* How many calls a stack holds, 0 if this is the last one; and how many there were before it. */
static cl_index most = 0, before = 0;

/* How many calls there are now. */
EMSCRIPTEN_KEEPALIVE int pg_depth(void) { return ecl_process_env()->ihs_stack.top->index; }
EMSCRIPTEN_KEEPALIVE void pg_stack(int calls, int began) { most = calls; before = began; }
EMSCRIPTEN_KEEPALIVE cl_object pg_apply(cl_object frame, cl_object function) {
  return __real_ecl_apply_from_stack_frame(frame, function);
}
cl_object __wrap_ecl_apply_from_stack_frame(cl_object frame, cl_object function) {
  cl_env_ptr env = ecl_process_env();
  /* A full stack moves ECL's limit, to leave room for a handler, and nothing moves it back: the
   * third time ECL would end. */
  if (env->c_stack.limit < lowest && (char *)emscripten_stack_get_current() > lowest)
    env->c_stack.limit = lowest;
  if (most && env->ihs_stack.top->index > before + most) return deeper(frame, function);
  return __real_ecl_apply_from_stack_frame(frame, function);
}

/*
 * The collector now and then clears what calls that have ended left on ECL's stack, by a recursion
 * as deep as that was: it filled the browser's stack after calls that had filled ECL's. It is not
 * needed: a collection looks only at what is in use.
 */
void *__wrap_GC_clear_stack(void *result) { return result; }

/* The function that was called last, read when the browser's stack ran out and ECL runs no more. */
EMSCRIPTEN_KEEPALIVE void pg_deepest(void) {
  compiling();
  struct ecl_ihs_frame *frame = ecl_process_env()->ihs_stack.top;
  /* What ECL calls a form that is evaluated. */
  cl_object form = ecl_make_symbol("BYTECODES", "SI");
  for (; frame && frame->index; frame = frame->next) {
    cl_object name = frame->function;
    if (name && ecl_t_of(name) == t_bytecodes) name = name->bytecodes.name;
    else if (name && ecl_t_of(name) == t_bclosure) name = name->bclosure.code->bytecodes.name;
    if (name && !Null(name) && ECL_SYMBOLP(name) && name != form) {
      tell(ecl_make_simple_base_string("deepest", -1), name->symbol.name);
      return;
    }
  }
}

EMSCRIPTEN_KEEPALIVE void pg_flush(bool errors) {
  fflush(stdout);
  if (errors) fflush(stderr);
}

/* ECL asks how large its C stack may grow, and takes 1 MB if nobody knows. */
int getrlimit(int which, struct rlimit *limit) {
  limit->rlim_cur = limit->rlim_max = which == RLIMIT_STACK
    ? emscripten_stack_get_base() - emscripten_stack_get_end() - 65536 : RLIM_INFINITY;
  return 0;
}
int setrlimit(int which, const struct rlimit *limit) { errno = EPERM; return -1; }

/* The time of `time' and `get-internal-run-time'. */
int getrusage(int who, struct rusage *usage) {
  double now = emscripten_get_now();
  memset(usage, 0, sizeof *usage);
  usage->ru_utime.tv_sec = now / 1000;
  usage->ru_utime.tv_usec = (now - 1000.0 * usage->ru_utime.tv_sec) * 1000;
  return 0;
}

/* No other program can be started, also not under Node.js, where Emscripten's own would. */
int system(const char *command) { errno = ENOSYS; return command ? -1 : 0; }

/* A program that sleeps shows first what it has printed. */
int __real_nanosleep(const struct timespec *time, struct timespec *left);
int __wrap_nanosleep(const struct timespec *time, struct timespec *left) {
  fflush(stdout);
  waiting();
  return __real_nanosleep(time, left);
}

/* Emscripten's C library computes these of a `long double' as of a `double' (its `expl' is `exp').
 * A program that prints 34 digits of one is told, once, that 16 are right. */
static void as_double(void) {
  static bool said;
  if (said || !ecl_get_option(ECL_OPT_BOOTED)) return;
  said = 1;
  fflush(stdout);
  fputs("Note: of long floats, exp, log, expt and what is made of them have the precision of double floats here.\n",
        stderr);
}
#define AS_DOUBLE(type, name)                                     \
  type __real_##name(type x);                                     \
  type __wrap_##name(type x) { as_double(); return __real_##name(x); }
#define AS_DOUBLE_2(type, name)                                   \
  type __real_##name(type x, type y);                             \
  type __wrap_##name(type x, type y) { as_double(); return __real_##name(x, y); }
typedef long double real;
typedef _Complex long double complex_real;
AS_DOUBLE(real, expl)
AS_DOUBLE(real, sinhl)
AS_DOUBLE(real, coshl)
AS_DOUBLE(real, tanhl)
AS_DOUBLE(real, asinhl)
AS_DOUBLE(real, acoshl)
AS_DOUBLE(real, atanhl)
AS_DOUBLE_2(real, powl)
AS_DOUBLE(complex_real, cexpl)
AS_DOUBLE(complex_real, clogl)
AS_DOUBLE(complex_real, csqrtl)
AS_DOUBLE(complex_real, csinhl)
AS_DOUBLE(complex_real, ccoshl)
AS_DOUBLE(complex_real, ctanhl)
AS_DOUBLE(complex_real, csinl)
AS_DOUBLE(complex_real, ccosl)
AS_DOUBLE(complex_real, ctanl)
AS_DOUBLE(complex_real, casinl)
AS_DOUBLE(complex_real, cacosl)
AS_DOUBLE(complex_real, catanl)
AS_DOUBLE(complex_real, casinhl)
AS_DOUBLE(complex_real, cacoshl)
AS_DOUBLE(complex_real, catanhl)
AS_DOUBLE_2(complex_real, cpowl)

real __real_logl(real x);
real __wrap_logl(real x) {
  int exponent;
  as_double();
  /* One that no double holds: by its logarithm to base 2. */
  if (x > 0 && isfinite(x) && (x > DBL_MAX || x < DBL_MIN)) {
    x = __real_logl(frexpl(x, &exponent));
    return x + exponent * 0.693147180559945309417232121458176568L;
  }
  return __real_logl(x);
}
