/*
 * Lua as one WebAssembly module with no JavaScript glue (built by
 * modules/languages/lua.nix with Emscripten, STANDALONE_WASM): the three
 * operations the package's workers need, over Lua's own C sources.
 *
 *   pg_check(code, len)   parse a chunk: the diagnostics worker
 *   pg_run(pre, plen, code, len)
 *                         run a chunk in a fresh state: the run worker
 *   pg_list(code, len)    the bytecode listing of a chunk, as `luac -l -l`
 *
 * Each returns a Lua status (0 is LUA_OK); `pg_text` and `pg_text_len` give
 * the message or listing it left. A program reads and writes C's own streams,
 * and `os.exit` is C's `exit`: all three are functions of WASI that engine.ts
 * gives. `playground.library` is the one import beside them: a file of the
 * site's libraries, which `require` asks for (prelude.lua).
 */
#include <errno.h>
#include <fcntl.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdio_ext.h>
#include <stdlib.h>
#include <string.h>

#include "lua.h"
#include "lualib.h"
#include "lauxlib.h"

#define PG_EXPORT __attribute__((used, visibility("default")))

/* The text of the library file `path`, allocated with `malloc`, and its length; NULL without one. */
__attribute__((import_module("playground"), import_name("library")))
extern char *pg_library(const char *path, size_t length, size_t *size);

/* The text of the last operation. */
static char *text = NULL;
static size_t text_len = 0;
static size_t text_cap = 0;

static void text_reset(void) { text_len = 0; }

static void text_add(const char *s, size_t n) {
  if (text_len + n + 1 > text_cap) {
    size_t cap = (text_len + n + 1) * 2;
    char *grown = realloc(text, cap);
    /* Out of memory: keep what the buffer holds rather than trap. */
    if (!grown) return;
    text = grown;
    text_cap = cap;
  }
  memcpy(text + text_len, s, n);
  text_len += n;
  text[text_len] = '\0';
}

static int pg_printf(const char *format, ...) {
  char stack[512];
  va_list args;
  va_start(args, format);
  int n = vsnprintf(stack, sizeof stack, format, args);
  va_end(args);
  if (n >= (int)sizeof stack) {
    char *heap = malloc(n + 1);
    if (heap) {
      va_start(args, format);
      vsnprintf(heap, n + 1, format, args);
      va_end(args);
      text_add(heap, n);
      free(heap);
    }
  } else if (n > 0) {
    text_add(stack, n);
  }
  return n;
}

/* luac's listing code, with its printf going to the buffer. */
#define main luac_main
#define printf pg_printf
#include "luac.c"
#undef printf
#undef main

/* The chunk's name: the prefix of its messages, `main.lua:3: …`. */
#define CHUNK "=main.lua"

/* What `io.open` and the like reach: there are no files, and none can be made. */
int __syscall_openat(int directory, const char *path, int flags, ...) {
  return flags & O_CREAT ? -EROFS : -ENOENT;
}

/* The streams as a new process has them, but that each piece written goes out at once. */
static void fresh_streams(void) {
  __fpurge(stdin);
  clearerr(stdin);
  setvbuf(stdout, NULL, _IONBF, 0);
}

static int run_library(lua_State *L) {
  size_t n, size = 0;
  const char *path = luaL_checklstring(L, 1, &n);
  char *file = pg_library(path, n, &size);
  if (!file) return 0;
  lua_pushlstring(L, file, size);
  free(file);
  return 1;
}

/* Like lua.c's: an error message with a traceback. */
static int message_handler(lua_State *L) {
  const char *msg = lua_tostring(L, 1);
  if (msg == NULL) {
    if (luaL_callmeta(L, 1, "__tostring") && lua_type(L, -1) == LUA_TSTRING)
      return 1;
    msg = lua_pushfstring(L, "(error object is a %s value)", luaL_typename(L, 1));
  }
  luaL_traceback(L, L, msg, 1);
  return 1;
}

static void keep_message(lua_State *L) {
  size_t n;
  const char *s = lua_tolstring(L, -1, &n);
  text_reset();
  if (s) text_add(s, n);
}

PG_EXPORT int pg_check(const char *code, size_t len) {
  lua_State *L = luaL_newstate();
  if (!L) return LUA_ERRMEM;
  text_reset();
  int status = luaL_loadbufferx(L, code, len, CHUNK, "t");
  if (status != LUA_OK) keep_message(L);
  lua_close(L);
  return status;
}

PG_EXPORT int pg_run(const char *prelude, size_t prelude_len, const char *code, size_t len) {
  lua_State *L = luaL_newstate();
  if (!L) return LUA_ERRMEM;
  text_reset();
  fresh_streams();
  luaL_openlibs(L);
  /* As the standalone interpreter: a program turns warnings on with `warn("@on")`. */
  lua_warning(L, "@off", 0);
  lua_pushcfunction(L, run_library);
  lua_setglobal(L, "__pg_library");
  int status = luaL_loadbufferx(L, prelude, prelude_len, "=prelude", "t");
  if (status == LUA_OK) status = lua_pcall(L, 0, 0, 0);
  if (status == LUA_OK) {
    lua_pushcfunction(L, message_handler);
    status = luaL_loadbufferx(L, code, len, CHUNK, "t");
    if (status == LUA_OK) status = lua_pcall(L, 0, 0, lua_gettop(L) - 1);
  }
  if (status != LUA_OK) keep_message(L);
  lua_close(L);
  return status;
}

PG_EXPORT int pg_list(const char *code, size_t len) {
  lua_State *L = luaL_newstate();
  if (!L) return LUA_ERRMEM;
  text_reset();
  int status = luaL_loadbufferx(L, code, len, CHUNK, "t");
  if (status == LUA_OK) PrintFunction(toproto(L, -1), 1);
  else keep_message(L);
  lua_close(L);
  return status;
}

PG_EXPORT const char *pg_text(void) { return text ? text : ""; }
PG_EXPORT size_t pg_text_len(void) { return text_len; }
PG_EXPORT const char *pg_version(void) { return LUA_RELEASE; }
