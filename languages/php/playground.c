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
#include <emscripten/em_js.h>
#include <errno.h>
#include <locale.h>
#include <netdb.h>
#include <spawn.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <time.h>
#include <ucontext.h>
#include <unistd.h>

#include "ext/standard/php_string.h"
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

#define PG_NO_NETWORK "There is no network in the browser"

/* PHP tells of a missing network by an error's number, and of `https`, which needs openssl, that
 * somebody may have forgotten it. Gives the message with the plain words for either in it. */
static zend_string *pg_plain(zend_string *message) {
  char no_host[80];
  snprintf(no_host, sizeof no_host, "php_network_getaddresses: gethostbyname failed. errno=%d", ENETDOWN);
  const char *const said[] = {
      no_host,
      "Unable to find the wrapper \"https\" - did you forget to enable it when you configured PHP?",
      "Unable to find the wrapper \"ftps\" - did you forget to enable it when you configured PHP?"};
  for (int i = 0; i < 3; i++)
    if (strstr(ZSTR_VAL(message), said[i]))
      return php_str_to_str(ZSTR_VAL(message), ZSTR_LEN(message), said[i], strlen(said[i]),
                            ZEND_STRL(PG_NO_NETWORK));
  return zend_string_copy(message);
}

/* Called for each message that no handler of the program's took. */
static void pg_error(int type, zend_string *file, const uint32_t line, zend_string *given) {
  int kind = type & E_ALL;
  zend_string *message = pg_plain(given);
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
  zend_string_release(message);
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

/* What a page cannot know or do, where Emscripten answers with invented values or with
 * nothing: a warning in plain words, and the function's own answer for a failure. */
static ZEND_NAMED_FUNCTION(pg_no_rusage) {
  zend_long mode = 0;
  if (zend_parse_parameters(ZEND_NUM_ARGS(), "|l", &mode) == FAILURE) RETURN_THROWS();
  php_error_docref(NULL, E_WARNING, "A page cannot measure the processor's time; hrtime() "
                                    "tells the time that passes");
  RETURN_FALSE;
}

static ZEND_NAMED_FUNCTION(pg_no_load) {
  ZEND_PARSE_PARAMETERS_NONE();
  php_error_docref(NULL, E_WARNING, "A page cannot see how busy the machine is");
  RETURN_FALSE;
}

static ZEND_NAMED_FUNCTION(pg_no_disk) {
  zend_string *path;
  if (zend_parse_parameters(ZEND_NUM_ARGS(), "P", &path) == FAILURE) RETURN_THROWS();
  php_error_docref(NULL, E_WARNING, "There is no disk in the browser: files are in memory");
  RETURN_FALSE;
}

#define PG_NO_SERVICES "There is no list of services in the browser"

static ZEND_NAMED_FUNCTION(pg_no_service_name) {
  zend_string *service, *protocol;
  if (zend_parse_parameters(ZEND_NUM_ARGS(), "PP", &service, &protocol) == FAILURE) RETURN_THROWS();
  php_error_docref(NULL, E_WARNING, PG_NO_SERVICES);
  RETURN_FALSE;
}

static ZEND_NAMED_FUNCTION(pg_no_service_port) {
  zend_long port;
  zend_string *protocol;
  if (zend_parse_parameters(ZEND_NUM_ARGS(), "lP", &port, &protocol) == FAILURE) RETURN_THROWS();
  php_error_docref(NULL, E_WARNING, PG_NO_SERVICES);
  RETURN_FALSE;
}

/* gethostbyname() and gethostbyaddr() give back what they got when they find nothing,
 * gethostbynamel() gives false. */
static void pg_no_host(INTERNAL_FUNCTION_PARAMETERS, bool back) {
  zend_string *host;
  if (zend_parse_parameters(ZEND_NUM_ARGS(), "P", &host) == FAILURE) RETURN_THROWS();
  php_error_docref(NULL, E_WARNING, PG_NO_NETWORK);
  if (back) RETURN_STR_COPY(host);
  RETURN_FALSE;
}

static ZEND_NAMED_FUNCTION(pg_no_host_back) {
  pg_no_host(INTERNAL_FUNCTION_PARAM_PASSTHRU, true);
}
static ZEND_NAMED_FUNCTION(pg_no_host_false) {
  pg_no_host(INTERNAL_FUNCTION_PARAM_PASSTHRU, false);
}

/* syslog() has no failure value. */
static ZEND_NAMED_FUNCTION(pg_no_syslog) {
  zend_long priority;
  zend_string *message;
  if (zend_parse_parameters(ZEND_NUM_ARGS(), "lS", &priority, &message) == FAILURE) RETURN_THROWS();
  php_error_docref(NULL, E_WARNING, "There is no system log in the browser");
  RETURN_TRUE;
}

/* Emscripten's nice() fails, for which PHP gives a reason that is not this one. */
static ZEND_NAMED_FUNCTION(pg_no_nice) {
  zend_long change;
  if (zend_parse_parameters(ZEND_NUM_ARGS(), "l", &change) == FAILURE) RETURN_THROWS();
  php_error_docref(NULL, E_WARNING, "A page cannot change its priority");
  RETURN_FALSE;
}

/* ini_set('max_execution_time', …) is set_time_limit() by another name. */
static ZEND_INI_MH(pg_no_ini_change) { return FAILURE; }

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

/* Emscripten's own do nothing and report success. A system refuses them to a user. */
int chown(const char *path, uid_t owner, gid_t group) {
  errno = EPERM;
  return -1;
}
int lchown(const char *path, uid_t owner, gid_t group) { return chown(path, owner, group); }

/* Emscripten's flock() says yes to everything. A lock belongs to one opening of a file, which the
 * copies of a handle share (`shared`), and ends with the last of them. `mode`: 0 frees, 1 is
 * LOCK_SH, 2 is LOCK_EX. Gives 1 if another opening holds the file. */
EM_JS(int, pg_lock, (int fd, int mode), {
  const stream = FS.getStream(fd);
  if (!stream) return -1;
  const locks = (stream.node.pgLocks ??= new Map());
  for (const [owner, held] of locks) {
    if (!FS.streams.some((other) => other?.shared === owner)) locks.delete(owner);
    else if (owner !== stream.shared && mode + held > 2) return 1;
  }
  if (mode) locks.set(stream.shared, mode);
  else locks.delete(stream.shared);
  return 0;
});

int flock(int fd, int operation) {
  int taken = pg_lock(fd, operation & LOCK_UN ? 0 : operation & LOCK_EX ? 2 : 1);
  if (taken == 0) return 0;
  if (taken == 1 && !(operation & LOCK_NB))
    php_error_docref(NULL, E_WARNING, "The program itself holds this lock through another handle: "
                                      "to wait for it would never end");
  errno = taken < 0 ? EBADF : operation & LOCK_NB ? EWOULDBLOCK : EDEADLK;
  return -1;
}

/* The C library takes any name for a locale and goes on as before. It has this one, under
 * three names; a text for all categories holds one for each, between semicolons. The link
 * puts this function in place of setlocale (_php/php.nix). */
char *__real_setlocale(int category, const char *name);

static bool pg_known_locale(const char *name) {
  static const char *const known[] = {"C", "POSIX", "C.UTF-8", "C.utf8"};
  for (;;) {
    size_t length = strcspn(name, ";"), i = 0;
    while (i < 4 && (strlen(known[i]) != length || strncmp(name, known[i], length))) i++;
    if (i == 4) return false;
    if (!name[length]) return true;
    name += length + 1;
  }
}

char *__wrap_setlocale(int category, const char *name) {
  if (name && *name && !pg_known_locale(name)) return NULL;
  if (name && !*name) {
    /* The environment names it, which the program can change: LC_ALL before the category's own
     * variable before LANG. */
    static const char *const own[LC_ALL] = {"LC_CTYPE",   "LC_NUMERIC",  "LC_TIME",
                                            "LC_COLLATE", "LC_MONETARY", "LC_MESSAGES"};
    for (int i = 0; i < LC_ALL; i++) {
      if (category != LC_ALL && category != i) continue;
      const char *const variables[] = {"LC_ALL", own[i], "LANG"};
      const char *value = NULL;
      for (int j = 0; j < 3 && !(value && *value); j++) value = getenv(variables[j]);
      if (value && *value && !pg_known_locale(value)) return NULL;
    }
  }
  return __real_setlocale(category, name);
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
  zend_ini_entry *limit = zend_hash_str_find_ptr(EG(ini_directives), ZEND_STRL("max_execution_time"));
  if (limit) limit->on_modify = pg_no_ini_change;
  pg_replace("getrusage", pg_no_rusage);
  pg_replace("sys_getloadavg", pg_no_load);
  pg_replace("disk_free_space", pg_no_disk);
  pg_replace("diskfreespace", pg_no_disk);
  pg_replace("disk_total_space", pg_no_disk);
  pg_replace("getservbyname", pg_no_service_name);
  pg_replace("getservbyport", pg_no_service_port);
  pg_replace("gethostbyname", pg_no_host_back);
  pg_replace("gethostbyaddr", pg_no_host_back);
  pg_replace("gethostbynamel", pg_no_host_false);
  pg_replace("syslog", pg_no_syslog);
  pg_replace("proc_nice", pg_no_nice);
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
