/*
 * The entry points of the Scheme package's WebAssembly module. Chibi-Scheme's
 * own `main.c` is concatenated before this file, so that it reaches the
 * static set-up functions of the interpreter's command line:
 *
 *   pg_init()      starts Chibi, defines the driver's `json-string` (a string as
 *                  JSON, escaped in C), loads the driver (driver.scm, from the
 *                  module's in-memory file system) and keeps its procedures;
 *                  answers "" or, if that fails, an error as below
 *   pg_call(text)  `pg-call` of the driver on a request, answered as a string
 *   pg_eval(file, line, text)
 *                  evaluates one form, which stands at that line of that file, as
 *                  Chibi's own `load` does: from C, so that what the program
 *                  raises comes back here and a continuation of an earlier form can
 *                  be resumed. The driver words the answer
 *
 * Both run to completion and return: no main loop, no blocking read. What the
 * program writes goes to JavaScript as it is written (`Module.pgPrint`). `exit`
 * and a full heap leave the module for good (`Module.pgExit`, `Module.pgFull`,
 * which throw). An exception that escapes the driver is answered as a JSON
 * object with an `error` (see `pg_error`). Built by
 * modules/languages/_scheme/chibi.nix.
 */

#include <emscripten.h>
#include <stdint.h>

EM_JS(void, pg_print, (int stream, const char *at, size_t length), {
  Module["pgPrint"](stream, HEAPU8.subarray(at, at + length));
});
EM_JS(void, pg_exit, (int status), { Module["pgExit"](status); });
EM_JS(void, pg_full, (void), { Module["pgFull"](); });

/* What gc.c calls when there is no memory for the program (chibi.patch). */
void pg_out_of_memory(void) { pg_full(); }

/* `(exit)`: linked in the place of the C library's (`--wrap=exit`). */
_Noreturn void __wrap_exit(int status) {
  pg_exit(status);
  __builtin_unreachable();
}

/* A stream that hands over each write at once: 1 is the output, 2 the errors. */
static ssize_t pg_write(void *stream, const char *text, size_t length) {
  pg_print((int)stream, text, length);
  return length;
}
static FILE *pg_stream(int stream) {
  cookie_io_functions_t calls = {.write = pg_write};
  FILE *file = fopencookie((void *)stream, "w", calls);
  setvbuf(file, NULL, _IONBF, 0);
  return file;
}

/* The heap size past which the interpreter stops asking for more: the last part it asked for
   may end beyond it. chibi.patch makes the collector call `pg_out_of_memory` once little is free. */
#define PG_MAXIMUM_HEAP (384u * 1024 * 1024)

static sexp pg_ctx = NULL;
static sexp pg_proc = NULL;
/* The driver's `ended` and `failed`: the answer to a value, and to what was raised. */
static sexp pg_ended = NULL;
static sexp pg_failed = NULL;
/* Where a program's forms are evaluated, which `pg-program!` sets. */
static sexp pg_env = NULL;
/* The last answer, on the heap: the next one frees it. */
static char *pg_answer = NULL;
/* What a call returns: `pg_answer`, or a static text when there was no memory for it. */
static const char *pg_reply = "";

/* The longest text `pg_escape` takes, so that its count (at most 6 bytes a byte) and a few
   bytes around it stay within `size_t`. */
#define PG_ESCAPABLE ((SIZE_MAX - 64) / 6)

/*
 * Makes `answer` (from malloc, or NULL when it failed) the last answer. Without one, a call
 * answers that memory ran out.
 */
static void pg_set(char *answer) {
  free(pg_answer);
  pg_answer = answer;
  pg_reply = answer ? answer : "{\"error\":\"out of memory\"}";
}

/*
 * Writes `text` (`n` bytes of UTF-8) into `out` escaped for a JSON string, without the quotes,
 * and answers how many bytes that takes; with `out` NULL it only counts them.
 */
static size_t pg_escape(const char *text, size_t n, char *out) {
  size_t i, j = 0;
  for (i = 0; i < n; i++) {
    unsigned char c = (unsigned char)text[i];
    if (c == '"' || c == '\\') {
      if (out) {
        out[j] = '\\';
        out[j + 1] = c;
      }
      j += 2;
    } else if (c < 0x20) {
      if (out) sprintf(out + j, "\\u%04x", c);
      j += 6;
    } else {
      if (out) out[j] = c;
      j++;
    }
  }
  return j;
}

/*
 * (json-string s): the string as a JSON string, for the driver. Here and not in Scheme: a loop
 * over the characters there takes seconds a megabyte, and a program may print many.
 */
static sexp pg_json_string(sexp ctx, sexp self, sexp_sint_t argc, sexp s) {
  const char *text;
  size_t n, j;
  char *buf;
  sexp res;
  if (!sexp_stringp(s)) return sexp_type_exception(ctx, self, SEXP_STRING, s);
  text = sexp_string_data(s);
  n = sexp_string_size(s);
  buf = n > PG_ESCAPABLE ? NULL : malloc(pg_escape(text, n, NULL) + 2);
  if (!buf) return sexp_global(ctx, SEXP_G_OOM_ERROR);
  buf[0] = '"';
  j = 1 + pg_escape(text, n, buf + 1);
  buf[j++] = '"';
  res = sexp_c_string(ctx, buf, j);
  free(buf);
  return res;
}

/* (pg-program! env): the environment of the forms that follow. */
static sexp pg_program(sexp ctx, sexp self, sexp_sint_t argc, sexp env) {
  sexp_assert_type(ctx, sexp_envp, SEXP_ENV, env);
  if (pg_env) sexp_release_object(ctx, pg_env);
  pg_env = env;
  sexp_preserve_object(ctx, pg_env);
  return SEXP_VOID;
}

/*
 * Sets the answer to {"error":"<the exception, printed>"}: an exception that no Scheme
 * handler caught (the stack ran out), or why the driver could not start.
 */
static void pg_error(sexp ctx, sexp exn) {
  sexp_gc_var2(out, str);
  sexp_gc_preserve2(ctx, out, str);
  out = sexp_open_output_string(ctx);
  sexp_print_exception(ctx, exn, out);
  str = sexp_get_output_string(ctx, out);
  if (sexp_stringp(str)) {
    static const char prefix[] = "{\"error\":\"";
    const char *text = sexp_string_data(str);
    size_t n = sexp_string_size(str), j = sizeof(prefix) - 1;
    char *buf;
    /* The message without its "ERROR: " and its line break. */
    if (strncmp(text, "ERROR: ", 7) == 0) {
      text += 7;
      n -= 7;
    }
    while (n > 0 && text[n - 1] == '\n') n--;
    buf = n > PG_ESCAPABLE ? NULL : malloc(j + pg_escape(text, n, NULL) + 3);
    if (buf) {
      memcpy(buf, prefix, j);
      j += pg_escape(text, n, buf + j);
      buf[j++] = '"';
      buf[j++] = '}';
      buf[j] = 0;
    }
    pg_set(buf);
  } else {
    pg_set(strdup("{\"fatal\":true,\"error\":\"unknown\"}"));
  }
  sexp_gc_release2(ctx);
}

/* A procedure of the driver, kept from the collector. */
static sexp pg_driver(sexp ctx, sexp env, const char *name) {
  sexp proc = sexp_env_ref(ctx, env, sexp_intern(ctx, name, -1), SEXP_FALSE);
  if (!sexp_procedurep(proc)) return NULL;
  sexp_preserve_object(ctx, proc);
  return proc;
}

EMSCRIPTEN_KEEPALIVE const char *pg_init(void) {
  sexp ctx, env, tmp;
  sexp_scheme_init();
  do_init_context(&ctx, &env, 0, PG_MAXIMUM_HEAP, 0);
  pg_ctx = ctx;
  env = sexp_load_standard_repl_env(ctx, env, SEXP_SEVEN, 0, 0);
  if (sexp_exceptionp(env)) {
    pg_error(ctx, env);
    return pg_reply;
  }
  /* The driver's own environment: Scheme's standard libraries, the
     interpreter's meta library and its AST library. */
  env = sexp_eval_string(
      ctx, "(mutable-environment '(scheme small) '(meta) '(chibi ast) '(chibi))",
      -1, sexp_global(ctx, SEXP_G_META_ENV));
  if (sexp_exceptionp(env)) {
    pg_error(ctx, env);
    return pg_reply;
  }
  sexp_define_foreign(ctx, env, "json-string", 1, pg_json_string);
  sexp_define_foreign(ctx, env, "pg-program!", 1, pg_program);
  tmp = sexp_c_string(ctx, "/driver.scm", -1);
  tmp = sexp_load(ctx, tmp, env);
  if (sexp_exceptionp(tmp)) {
    pg_error(ctx, tmp);
    return pg_reply;
  }
  /* The program's streams: only now, as the libraries above have nothing to say to a reader. */
  sexp_load_standard_ports(ctx, env, NULL, pg_stream(1), pg_stream(2), 0);
  pg_proc = pg_driver(ctx, env, "pg-call");
  pg_ended = pg_driver(ctx, env, "ended");
  pg_failed = pg_driver(ctx, env, "failed");
  if (!pg_proc || !pg_ended || !pg_failed)
    return "{\"fatal\":true,\"error\":\"the driver lacks a procedure\"}";
  return "";
}

/*
 * The string that a procedure of the driver gives for `args`, as the answer. `top` is where
 * the stack stood before: an exception that escapes leaves it where it ended, and without
 * putting it back every later request would run out of stack too.
 */
static const char *pg_reply_of(sexp ctx, sexp proc, sexp args, sexp_sint_t top) {
  sexp_gc_var1(res);
  sexp_gc_preserve1(ctx, res);
  res = sexp_apply(ctx, proc, args);
  if (sexp_exceptionp(res)) {
    sexp_stack_top(sexp_context_stack(ctx)) = top;
    sexp_context_top(ctx) = top;
    pg_error(ctx, res);
  } else if (sexp_stringp(res)) {
    size_t n = sexp_string_size(res);
    char *buf = malloc(n + 1);
    if (buf) {
      memcpy(buf, sexp_string_data(res), n);
      buf[n] = 0;
    }
    pg_set(buf);
  } else {
    pg_set(strdup("{\"fatal\":true,\"error\":\"no answer\"}"));
  }
  sexp_gc_release1(ctx);
  return pg_reply;
}

EMSCRIPTEN_KEEPALIVE const char *pg_call(const char *request) {
  sexp ctx = pg_ctx;
  sexp_sint_t top = sexp_stack_top(sexp_context_stack(ctx));
  sexp_gc_var1(args);
  sexp_gc_preserve1(ctx, args);
  args = sexp_c_string(ctx, request, -1);
  args = sexp_list1(ctx, args);
  pg_reply_of(ctx, pg_proc, args, top);
  sexp_gc_release1(ctx);
  return pg_reply;
}

EMSCRIPTEN_KEEPALIVE const char *pg_eval(const char *file, int line, const char *text) {
  sexp ctx = pg_ctx, inner;
  sexp_sint_t top = sexp_stack_top(sexp_context_stack(ctx));
  int raised = 1;
  sexp_gc_var5(in, res, args, child, params);
  sexp_gc_preserve5(ctx, in, res, args, child, params);
  in = sexp_c_string(ctx, text, -1);
  in = sexp_open_input_string(ctx, in);
  /* Each list that is read keeps its line, for the place of an error. */
  sexp_port_name(in) = sexp_c_string(ctx, file, -1);
  sexp_port_sourcep(in) = 1;
  sexp_port_line(in) = line;
  res = sexp_read(ctx, in);
  if (!sexp_exceptionp(res)) {
    /* `sexp_eval`, but for the last line: a value that is an exception is not a failure. */
    sexp_sint_t before = sexp_context_top(ctx);
    params = sexp_context_params(ctx);
    sexp_context_params(ctx) = SEXP_NULL;
    inner = sexp_make_eval_context(ctx, NULL, pg_env, 0, 0);
    child = sexp_context_child(ctx);
    sexp_context_child(ctx) = inner;
    res = sexp_exceptionp(inner) ? inner : sexp_compile_op(inner, NULL, 2, res, pg_env);
    if (!sexp_exceptionp(res)) {
      res = sexp_apply(inner, res, SEXP_NULL);
      raised = sexp_exceptionp(res) &&
               (sexp_context_errorp(inner) || res == sexp_global(ctx, SEXP_G_OOS_ERROR) ||
                res == sexp_global(ctx, SEXP_G_OOM_ERROR));
    }
    sexp_context_child(ctx) = child;
    sexp_context_params(ctx) = params;
    sexp_context_top(ctx) = before;
  }
  if (raised) {
    args = sexp_exception_stack_trace(res) ? sexp_exception_stack_trace(res) : SEXP_NULL;
    args = sexp_list1(ctx, args);
    args = sexp_cons(ctx, sexp_exception_procedure(res) ? sexp_exception_procedure(res) : SEXP_FALSE, args);
    args = sexp_cons(ctx, res, args);
  } else {
    args = sexp_list1(ctx, res);
  }
  pg_reply_of(ctx, raised ? pg_failed : pg_ended, args, top);
  sexp_gc_release5(ctx);
  return pg_reply;
}
