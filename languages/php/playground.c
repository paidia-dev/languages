/*
 * The package's own C, linked with PHP's embed library (built by
 * modules/languages/_php/php.nix). PHP itself is as released: this file calls it, and
 * defines the few C library functions that Emscripten lacks or answers wrongly for PHP.
 *
 *   pg_argument(text)   adds an argument of the command line
 *   pg_run()            the command-line interpreter, start to end, by PHP's own
 *                       `do_php_cli`
 *   pg_lint(path)       compiles a file and runs nothing, as `php -l` does; may be
 *                       called again
 *   pg_reports()        the errors, warnings and notices of the last call, each with
 *                       its place
 *
 * PHP names the line of a message. For a syntax error its scanner still holds the
 * token it stopped at when the error is thrown, so that one has its exact bytes.
 */
#include <errno.h>
#include <netdb.h>
#include <spawn.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <ucontext.h>
#include <unistd.h>

#include "sapi/embed/php_embed.h"
#include "sapi/cli/cli.h"
#include "zend_exceptions.h"
#include "zend_fibers.h"
#include "zend_language_scanner.h"

#define PG_EXPORT __attribute__((used, visibility("default")))

/* The reports, one after the other: `type line start length`, the numbers in
 * decimal with a space between, then the file and the message, each after a
 * unit separator (0x1F), and a record separator (0x1E). Start and length are
 * bytes, -1 if unknown. */
static char *reports = NULL;
static size_t reports_len = 0;
static size_t reports_cap = 0;

/* A program can warn in an endless loop: the first ones are enough. An error ends the
 * program, and is always told. */
#define MAX_REPORTS 200
static int reports_count = 0;

static void reports_add(const char *s, size_t n) {
  if (reports_len + n > reports_cap) {
    size_t cap = (reports_len + n) * 2;
    char *grown = realloc(reports, cap);
    if (!grown) return;
    reports = grown;
    reports_cap = cap;
  }
  memcpy(reports + reports_len, s, n);
  reports_len += n;
}

/* A text up to its first NUL: the name of an anonymous class holds one, where
 * PHP's own messages end too. The separators are not the text's to use. */
static void reports_text(const char *s) {
  size_t from = reports_len;
  reports_add(s, strlen(s));
  for (size_t i = from; i < reports_len; i++)
    if (reports[i] == 0x1E || reports[i] == 0x1F) reports[i] = ' ';
}

/* Where the scanner stood when the last syntax error was thrown. */
static long token_start = -1;
static long token_length = -1;
static uint32_t token_line = 0;

static void pg_exception(zend_object *exception) {
  if (!exception || exception->ce != zend_ce_parse_error || !CG(in_compilation)) return;
  token_start = -1;
  if (LANG_SCNG(yy_start) && LANG_SCNG(yy_text) >= LANG_SCNG(yy_start)) {
    token_start = (long)(LANG_SCNG(yy_text) - LANG_SCNG(yy_start));
    token_length = (long)LANG_SCNG(yy_leng);
    token_line = CG(zend_lineno);
  }
}

/* PHP tells a hook of an exception only inside a call. The program itself is compiled
 * outside any, so there it gets a call that has no function, as PHP makes for itself
 * where it needs one. */
static zend_op_array *(*php_compile_file)(zend_file_handle *, int);

static zend_op_array *pg_compile_file(zend_file_handle *file, int type) {
  static zend_execute_data outside;
  bool lend = !EG(current_execute_data);
  if (lend) {
    memset(&outside, 0, sizeof outside);
    EG(current_execute_data) = &outside;
  }
  zend_op_array *compiled = php_compile_file(file, type);
  if (lend) EG(current_execute_data) = NULL;
  return compiled;
}

static void (*php_reports)(int, zend_string *, const uint32_t, zend_string *);

/* Called for each message that no handler of the program's took. */
static void pg_error(int type, zend_string *file, const uint32_t line, zend_string *message) {
  int kind = type & E_ALL;
  if ((EG(error_reporting) & kind) && (reports_count < MAX_REPORTS || (kind & E_FATAL_ERRORS))) {
    char head[96];
    bool placed = kind == E_PARSE && token_start >= 0 && token_line == line;
    reports_count++;
    reports_add(head, snprintf(head, sizeof head, "%d %u %ld %ld\x1F", kind, (unsigned)line,
                               placed ? token_start : -1L, placed ? token_length : -1L));
    if (file) reports_text(ZSTR_VAL(file));
    reports_add("\x1F", 1);
    reports_text(ZSTR_VAL(message));
    reports_add("\x1E", 1);
  }
  token_start = -1;
  php_reports(type, file, line, message);
}

/* `readline`, from an extension that needs a terminal library: prints the prompt and
 * reads a line of STDIN, which it shares with `fgets(STDIN)`. */
ZEND_BEGIN_ARG_WITH_RETURN_TYPE_MASK_EX(arginfo_readline, 0, 0, MAY_BE_STRING | MAY_BE_FALSE)
  ZEND_ARG_TYPE_INFO_WITH_DEFAULT_VALUE(0, prompt, IS_STRING, 1, "null")
ZEND_END_ARG_INFO()

static ZEND_NAMED_FUNCTION(pg_readline) {
  zend_string *prompt = NULL;
  ZEND_PARSE_PARAMETERS_START(0, 1)
    Z_PARAM_OPTIONAL
    Z_PARAM_STR_OR_NULL(prompt)
  ZEND_PARSE_PARAMETERS_END();

  if (prompt) PHPWRITE(ZSTR_VAL(prompt), ZSTR_LEN(prompt));
  zval *input = zend_get_constant_str("STDIN", sizeof("STDIN") - 1);
  php_stream *stream = NULL;
  if (input) php_stream_from_zval_no_verify(stream, input);
  size_t length = 0;
  char *line = stream ? php_stream_get_line(stream, NULL, 0, &length) : NULL;
  if (!line) RETURN_FALSE;
  if (length > 0 && line[length - 1] == '\n') length--;
  if (length > 0 && line[length - 1] == '\r') length--;
  RETVAL_STRINGL(line, length);
  efree(line);
}

static const zend_function_entry pg_functions[] = {
  ZEND_RAW_FENTRY("readline", pg_readline, arginfo_readline, 0, NULL, NULL)
  ZEND_FE_END
};

/* A Fiber runs on a C stack of its own, which WebAssembly cannot switch to. */
static ZEND_NAMED_FUNCTION(pg_no_fiber) {
  zend_throw_error(NULL, "Fibers are not available in PHP in the browser");
}

/* PHP's tracked allocator counts what a program holds and never the most it held: the
 * answer would be 0. */
static ZEND_NAMED_FUNCTION(pg_no_peak) {
  zend_throw_error(NULL, "memory_get_peak_usage() is not available in PHP in the browser");
}

/* There are no timers: `false` is this function's answer when it cannot set the limit. */
static ZEND_NAMED_FUNCTION(pg_no_time_limit) {
  zend_long seconds;
  ZEND_PARSE_PARAMETERS_START(1, 1)
    Z_PARAM_LONG(seconds)
  ZEND_PARSE_PARAMETERS_END();
  RETURN_FALSE;
}

static void pg_replace(const char *name, zif_handler handler) {
  zend_function *function = zend_hash_str_find_ptr(CG(function_table), name, strlen(name));
  if (function) function->internal_function.handler = handler;
}

/* There is no network: no name has an address and no socket opens, and PHP says so.
 * Emscripten's own invent an address, and a connection that carries nothing. */
int gethostbyname_r(const char *name, struct hostent *host, char *buffer, size_t size,
                    struct hostent **found, int *error) {
  *found = NULL;
  *error = HOST_NOT_FOUND;
  errno = ENETDOWN;
  return 0;
}

int socket(int domain, int type, int protocol) {
  errno = ENETDOWN;
  return -1;
}

/* What PHP names and Emscripten has not. `php://fd/3` asks for the first; the others are
 * for a process, another user and a fiber, and say that there is none. */
int getdtablesize(void) { return (int)sysconf(_SC_OPEN_MAX); }

int posix_spawnp(pid_t *pid, const char *file, const posix_spawn_file_actions_t *actions,
                 const posix_spawnattr_t *attributes, char *const *argv, char *const *envp) {
  return ENOSYS;
}

static int pg_none(void) {
  errno = ENOSYS;
  return -1;
}

int initgroups(const char *user, gid_t group) { return pg_none(); }
int getcontext(ucontext_t *context) { return pg_none(); }
int swapcontext(ucontext_t *from, const ucontext_t *to) { return pg_none(); }
void makecontext(ucontext_t *context, void (*start)(void), int count, ...) {}

/* Emscripten's own two end the program with a JavaScript error for a protocol they do not
 * know, in a module compiled for 64 bits; its list is right. */
static struct protoent *pg_protocol(const char *name, int number) {
  struct protoent *p;
  setprotoent(1);
  while ((p = getprotoent()) && (name ? strcmp(p->p_name, name) : p->p_proto != number)) {}
  return p;
}

struct protoent *getprotobyname(const char *name) { return pg_protocol(name, 0); }
struct protoent *getprotobynumber(int number) { return pg_protocol(NULL, number); }

/* The C library's local time is UTC, as PHP's own dates are when nothing else is set, and
 * not the reader's: easter_date() and SQLite use the one and date() the other. */
time_t mktime(struct tm *time) { return timegm(time); }
struct tm *localtime(const time_t *at) { return gmtime(at); }
struct tm *localtime_r(const time_t *at, struct tm *time) { return gmtime_r(at, time); }

/* PHP calls this at the end of its start. */
static zend_result pg_started(void) {
  php_reports = zend_error_cb;
  zend_error_cb = pg_error;
  zend_throw_exception_hook = pg_exception;
  php_compile_file = zend_compile_file;
  zend_compile_file = pg_compile_file;
  zend_function *constructor = zend_ce_fiber->constructor;
  if (constructor) constructor->internal_function.handler = pg_no_fiber;
  pg_replace("memory_get_peak_usage", pg_no_peak);
  pg_replace("set_time_limit", pg_no_time_limit);
  /* How the allocator was chosen (engine.ts) is not the program's environment. */
  unsetenv("USE_ZEND_ALLOC");
  unsetenv("USE_TRACKED_ALLOC");
  return zend_register_functions(NULL, pg_functions, CG(function_table), MODULE_PERSISTENT);
}

/* The command line, one argument at a time. */
#define MAX_ARGUMENTS 128
static char *arguments[MAX_ARGUMENTS + 1];
static int arguments_count = 0;

PG_EXPORT void pg_argument(const char *text) {
  if (arguments_count < MAX_ARGUMENTS) arguments[arguments_count++] = strdup(text);
}

PG_EXPORT int pg_run(void) {
  zend_post_startup_cb = pg_started;
  return do_php_cli(arguments_count, arguments);
}

PG_EXPORT int pg_lint(const char *path) {
  static bool started = false;
  if (!started) {
    zend_post_startup_cb = pg_started;
    if (php_embed_init(0, NULL) == FAILURE) return FAILURE;
    started = true;
  } else if (php_request_startup() == FAILURE) {
    return FAILURE;
  }
  reports_len = 0;
  reports_count = 0;
  /* Nothing is displayed: every message is a report. */
  zend_string *setting = ZSTR_INIT_LITERAL("display_errors", 0);
  zend_alter_ini_entry_chars(setting, "0", 1, PHP_INI_USER, PHP_INI_STAGE_RUNTIME);
  zend_string_release(setting);
  zend_result result = FAILURE;
  zend_file_handle file;
  zend_stream_init_filename(&file, path);
  file.primary_script = true;
  zend_try {
    CG(skip_shebang) = 1;
    result = php_lint_script(&file);
  } zend_end_try();
  zend_destroy_file_handle(&file);
  php_request_shutdown(NULL);
  return result;
}

PG_EXPORT const char *pg_reports(void) {
  reports_add("", 1); /* the NUL that ends the text */
  if (reports_len > 0) reports_len--;
  return reports_len > 0 ? reports : "";
}
