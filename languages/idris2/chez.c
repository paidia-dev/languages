/*
 * Chez Scheme in a worker (./chez.ts): its start, its calls, and what a page has no counterpart
 * of. Linked with Chez's kernel, libffi and Idris's C support (modules/languages/_idris2/chez.nix),
 * which also writes `support_symbols`, the C functions a program can call.
 */
#include <emscripten.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/types.h>

#include "scheme.h"

void support_symbols(void);
void pbchunk_register(void);

EM_JS(void, page_reply, (const char *text), { Module.reply(UTF8ToString(text)); });

/* The program's end by itself, by a crash and by an error of Scheme: none of them returns. */
EM_JS(void, page_exit, (int status), { Module.exit(status); });
EM_JS(void, page_crash, (const char *why), { Module.crash(UTF8ToString(why)); });
EM_JS(void, page_error, (const char *why), { Module.error(UTF8ToString(why)); });

/* Before each: the text that is still on its way. */
static void exit_flushed(int status) { fflush(NULL); page_exit(status); }
static void crash_flushed(const char *why) { fflush(NULL); page_crash(why); }
static void error_flushed(const char *why) { fflush(NULL); page_error(why); }

/* The system functions a page cannot give. `page_cannot` ends a program; in the compiler, which
   asks for the version of a Chez Scheme it does not start, it returns. */
EM_JS(void, page_cannot, (const char *what), { Module.cannot(UTF8ToString(what)); });

static void cannot_flushed(const char *what) {
  fflush(NULL);
  page_cannot(what);
  errno = ENOSYS;
}

int system(const char *command) { cannot_flushed("starts another program"); return -1; }
FILE *popen(const char *command, const char *mode) {
  cannot_flushed("starts another program");
  return NULL;
}
int pclose(FILE *file) { errno = ENOSYS; return -1; }
pid_t fork(void) { cannot_flushed("starts another program"); return -1; }
int socket(int domain, int type, int protocol) {
  cannot_flushed("opens a network connection");
  return -1;
}

/* In C it returns a number, which Idris does not declare: WebAssembly refuses such a call. */
int idris2_removeDir(char *path);
static void remove_dir(char *path) { idris2_removeDir(path); }

/* Every library is linked in, so there is none to load. */
static void load_shared_object(const char *path) { (void)path; }

static void symbols(void) {
  Sforeign_symbol("(cs)load_shared_object", (void *)load_shared_object);
  Sforeign_symbol("page_reply", (void *)page_reply);
  Sforeign_symbol("page_crash", (void *)crash_flushed);
  Sforeign_symbol("page_error", (void *)error_flushed);
  Sforeign_symbol("page_exit", (void *)exit_flushed);
  Sforeign_symbol("page_cannot", (void *)cannot_flushed);
  support_symbols();
  Sregister_symbol("idris2_removeDir", (void *)remove_dir);
  Sforeign_symbol("exit", (void *)exit_flushed);
}

/* Starts Chez from boot files, named with spaces between them. */
EMSCRIPTEN_KEEPALIVE void chez_start(char *boots) {
  /* A line reaches the page when it ends. */
  setvbuf(stdout, NULL, _IOLBF, BUFSIZ);
  Sscheme_init(NULL);
  for (char *boot = strtok(boots, " "); boot; boot = strtok(NULL, " ")) Sregister_boot_file(boot);
  pbchunk_register();
  Sbuild_heap(NULL, symbols);
}

/* Calls the procedure of one string that has a name. */
EMSCRIPTEN_KEEPALIVE void chez_call(const char *name, const char *text) {
  Scall1(Stop_level_value(Sstring_to_symbol(name)), Sstring_utf8(text, -1));
  fflush(NULL);
}
