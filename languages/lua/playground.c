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
 * the message or listing it left. The imports are two. `playground.write` takes
 * what the program writes: the prelude (prelude.lua) routes `print` and
 * `io.write` to it. `playground.library` gives a file of the site's libraries,
 * which the prelude's `require` asks for.
 */
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "lua.h"
#include "lualib.h"
#include "lauxlib.h"

#define PG_EXPORT __attribute__((used, visibility("default")))

__attribute__((import_module("playground"), import_name("write")))
extern void pg_write(int stream, const char *text, size_t length);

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

static int run_write(lua_State *L) {
  int stream = (int)luaL_checkinteger(L, 1);
  size_t n;
  const char *s = luaL_checklstring(L, 2, &n);
  pg_write(stream, s, n);
  return 0;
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
  luaL_openlibs(L);
  lua_pushcfunction(L, run_write);
  lua_setglobal(L, "__pg_write");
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
