/*
 * The entry points of the Scheme package's WebAssembly module. Chibi-Scheme's
 * own `main.c` is concatenated before this file, so that it reaches the
 * static set-up functions of the interpreter's command line:
 *
 *   pg_init()      starts Chibi, defines the driver's `json-string` (a string as
 *                  JSON, escaped in C), loads the driver (driver.scm, from the
 *                  module's in-memory file system) and keeps its `pg-call`;
 *                  answers "" or, if that fails, an error as below
 *   pg_call(text)  `pg-call` of the driver on a request, answered as a string
 *
 * Both run to completion and return: no main loop, no blocking read. An
 * exception that escapes the driver is answered as a JSON object with an
 * `error` (see `pg_error`). Built by modules/languages/_scheme/chibi.nix.
 */

#include <emscripten.h>
#include <stdint.h>

/* The heap size past which the interpreter stops asking for more. It is a soft
   limit: a program that allocates without end is not stopped by it but by the
   host's timeout (docs/plan.md D48). */
#define PG_MAXIMUM_HEAP (384u * 1024 * 1024)

static sexp pg_ctx = NULL;
static sexp pg_proc = NULL;
/* The last answer, on the heap: the next one frees it. */
static char *pg_answer = NULL;
/* What a call returns: `pg_answer`, or a static text when there was no memory for it. */
static const char *pg_reply = "";

/* The longest text `pg_escape` takes, so that its count (at most 6 bytes a byte) and a few
   bytes around it stay within `size_t`. */
#define PG_ESCAPABLE ((SIZE_MAX - 64) / 6)

/*
 * Makes `answer` (from malloc, or NULL when it failed) the last answer. Without one, a call
 * answers that memory ran out: `field` is "fatal" or "recovered", as for `pg_error`.
 */
static void pg_set(char *answer, const char *field) {
  free(pg_answer);
  pg_answer = answer;
  if (answer)
    pg_reply = answer;
  else if (strcmp(field, "fatal") == 0)
    pg_reply = "{\"fatal\":true,\"error\":\"out of memory\"}";
  else
    pg_reply = "{\"recovered\":true,\"error\":\"out of memory\"}";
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

/*
 * Sets the answer to {<field>:true,"error":"<the exception, printed>"}: the
 * field is "fatal" if the driver could not start, and "recovered" if a request
 * ended in an exception that no Scheme handler caught (the stack ran out, the
 * heap did), which the caller reports as the error of that request.
 */
static void pg_error(sexp ctx, sexp exn, const char *field) {
  sexp_gc_var2(out, str);
  sexp_gc_preserve2(ctx, out, str);
  out = sexp_open_output_string(ctx);
  sexp_print_exception(ctx, exn, out);
  str = sexp_get_output_string(ctx, out);
  if (sexp_stringp(str)) {
    char prefix[64];
    const char *text = sexp_string_data(str);
    size_t n = sexp_string_size(str), j;
    char *buf;
    /* The message without its "ERROR: " and its line break. */
    if (strncmp(text, "ERROR: ", 7) == 0) {
      text += 7;
      n -= 7;
    }
    while (n > 0 && text[n - 1] == '\n') n--;
    j = sprintf(prefix, "{\"%s\":true,\"error\":\"", field);
    buf = n > PG_ESCAPABLE ? NULL : malloc(j + pg_escape(text, n, NULL) + 3);
    if (buf) {
      memcpy(buf, prefix, j);
      j += pg_escape(text, n, buf + j);
      buf[j++] = '"';
      buf[j++] = '}';
      buf[j] = 0;
    }
    pg_set(buf, field);
  } else {
    pg_set(strdup("{\"fatal\":true,\"error\":\"unknown\"}"), "fatal");
  }
  sexp_gc_release2(ctx);
}

EMSCRIPTEN_KEEPALIVE const char *pg_init(void) {
  sexp ctx, env, tmp, proc;
  sexp_scheme_init();
  do_init_context(&ctx, &env, 0, PG_MAXIMUM_HEAP, 0);
  pg_ctx = ctx;
  env = sexp_load_standard_repl_env(ctx, env, SEXP_SEVEN, 0, 0);
  if (sexp_exceptionp(env)) {
    pg_error(ctx, env, "fatal");
    return pg_reply;
  }
  /* The driver's own environment: Scheme's standard libraries, the
     interpreter's meta library and its AST library. */
  env = sexp_eval_string(
      ctx, "(mutable-environment '(scheme small) '(meta) '(chibi ast) '(chibi))",
      -1, sexp_global(ctx, SEXP_G_META_ENV));
  if (sexp_exceptionp(env)) {
    pg_error(ctx, env, "fatal");
    return pg_reply;
  }
  sexp_define_foreign(ctx, env, "json-string", 1, pg_json_string);
  tmp = sexp_c_string(ctx, "/driver.scm", -1);
  tmp = sexp_load(ctx, tmp, env);
  if (sexp_exceptionp(tmp)) {
    pg_error(ctx, tmp, "fatal");
    return pg_reply;
  }
  proc = sexp_env_ref(ctx, env, tmp = sexp_intern(ctx, "pg-call", -1), SEXP_FALSE);
  if (!sexp_procedurep(proc)) return "{\"fatal\":true,\"error\":\"no pg-call\"}";
  pg_proc = proc;
  sexp_preserve_object(ctx, pg_proc);
  return "";
}

EMSCRIPTEN_KEEPALIVE const char *pg_call(const char *request) {
  sexp ctx = pg_ctx;
  /* An exception that escapes leaves the interpreter's stack where it ended:
     without putting it back, every later request would run out of stack too. */
  sexp_sint_t top = sexp_stack_top(sexp_context_stack(ctx));
  sexp_gc_var2(arg, res);
  sexp_gc_preserve2(ctx, arg, res);
  arg = sexp_c_string(ctx, request, -1);
  res = sexp_apply1(ctx, pg_proc, arg);
  if (sexp_exceptionp(res)) {
    sexp_stack_top(sexp_context_stack(ctx)) = top;
    sexp_context_top(ctx) = top;
    pg_error(ctx, res, "recovered");
  } else if (sexp_stringp(res)) {
    size_t n = sexp_string_size(res);
    char *buf = malloc(n + 1);
    if (buf) {
      memcpy(buf, sexp_string_data(res), n);
      buf[n] = 0;
    }
    pg_set(buf, "recovered");
  } else {
    pg_set(strdup("{\"fatal\":true,\"error\":\"no answer\"}"), "fatal");
  }
  sexp_gc_release2(ctx);
  return pg_reply;
}
