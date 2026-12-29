/*
 * Lua as one WebAssembly module with no JavaScript glue (built by
 * modules/languages/lua.nix with Emscripten, STANDALONE_WASM): the three
 * operations the package's workers need, over Lua's own C sources.
 *
 *   pg_check(code, len)   parse a chunk: the diagnostics worker
 *   pg_run(pre, plen, code, len, watch, wlen)
 *                         run a chunk in a fresh state: the run worker. With
 *                         `watch` (steps.lua) it tells its steps
 *   pg_list(code, len)    the bytecode listing of a chunk, as `luac -l -l`
 *
 * Each returns a Lua status (0 is LUA_OK); `pg_text` and `pg_text_len` give
 * the message or listing it left. A program reads and writes C's own streams,
 * and `os.exit` is C's `exit`: all three are functions of WASI that engine.ts
 * gives. There are two imports beside them: `playground.library`, a file of the
 * site's libraries, which `require` asks for (prelude.lua), and
 * `playground.tell`, a place that a watched program comes to.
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

/* Hears where a watched program is. It does not come back once it has heard enough. */
__attribute__((import_module("playground"), import_name("tell")))
extern void pg_tell(const char *moment, size_t length);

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

/*
 * The steps of a run. Lua's hook tells the function that steps.lua returns of the program's own functions, those
 * of the chunk on the reader's lines: a call begins or returns, comes to a line, or goes on after another coroutine.
 */
static int first_line, last_line;
/* What was heard of last: the coroutine, its innermost call of the program, and what ran there. */
static lua_State *heard;
static const CallInfo *heard_call;
static int heard_code;

static int is_own(const CallInfo *ci) {
  if (!isLua(ci)) return 0;
  const Proto *p = ci_func(ci)->p;
  return p->source && strcmp(getstr(p->source), CHUNK) == 0 &&
         (p->linedefined == 0 || (first_line <= p->linedefined && p->linedefined <= last_line));
}

static int code_place(const CallInfo *ci) { return pcRel(ci->u.l.savedpc, ci_func(ci)->p); }

static int watch_tell(lua_State *L) {
  size_t n;
  const char *moment = luaL_checklstring(L, 1, &n);
  pg_tell(moment, n);
  return 0;
}

static int watch_calls(lua_State *L) {
  lua_State *of = lua_tothread(L, 1);
  int depth = 0, n = 0;
  for (CallInfo *ci = of->ci; ci != &of->base_ci; ci = ci->previous) depth++;
  lua_newtable(L);
  lua_Debug ar;
  for (int level = 0; lua_getstack(of, level, &ar); level++, depth--) {
    if (!is_own(ar.i_ci)) continue;
    lua_pushinteger(L, depth);
    lua_rawseti(L, -2, ++n);
    luaL_checkstack(of, 1, NULL);
    lua_getinfo(of, "lf", &ar);
    lua_xmove(of, L, 1);
    lua_rawseti(L, -2, ++n);
    lua_pushinteger(L, ar.currentline);
    lua_rawseti(L, -2, ++n);
  }
  return 1;
}

/*
 * What Lua says of a call's names leaves out those whose block has just ended: `y`, after `local y = x` at the
 * end of a loop. Their values are still there.
 */
static int watch_locals(lua_State *L) {
  lua_State *of = lua_tothread(L, 1);
  int above = -luaL_checkinteger(L, 2);
  int from = luaL_checkinteger(L, 3);
  for (CallInfo *ci = of->ci; ci != &of->base_ci; ci = ci->previous) above++;
  lua_Debug ar;
  lua_getstack(of, above, &ar);
  const Proto *p = ci_func(ar.i_ci)->p;
  int now = code_place(ar.i_ci), last = heard_code, count = 0;
  lua_newtable(L);
  luaL_checkstack(of, 1, NULL);
  for (int i = 0; i < p->sizelocvars; i++) {
    const LocVar *one = &p->locvars[i];
    int is_there = one->startpc <= now && now < one->endpc;
    if (!is_there && !(from >= 0 && one->endpc > from && one->endpc >= last)) continue;
    /* It got its value: an instruction between may have been skipped, as after an addition. */
    if (!is_there && one->startpc > last + 1 &&
        (one->startpc > now || luaG_getfuncline(p, one->startpc - 1) != luaG_getfuncline(p, last)))
      continue;
    int slot = 1;
    for (int k = 0; k < i; k++) slot += p->locvars[k].endpc >= one->endpc;
    if (!lua_getlocal(of, &ar, slot)) continue;
    lua_xmove(of, L, 1);
    lua_rawseti(L, -2, 2 * slot);
    lua_pushstring(L, getstr(one->varname));
    lua_rawseti(L, -2, 2 * slot - 1);
    if (slot > count) count = slot;
  }
  lua_pushinteger(L, count);
  return 2;
}

/* So many of the values that a call returns are told. */
#define MAX_RETURNED 20

static void watch(lua_State *L, lua_Debug *ar) {
  static const char *const events[] = {"call", "return", "line", "count", "tail call"};
  const CallInfo *call = ar->i_ci;
  int own = is_own(call);
  if (!own) {
    /* After an error that `pcall` caught, the calls that it ended have not returned. */
    if (ar->event == LUA_HOOKRET) call = call->previous;
    if (L == heard && (call == heard_call || !is_own(call))) return;
  }
  heard = L;
  heard_call = call;
  heard_code = L->oldpc;
  luaL_checkstack(L, MAX_RETURNED + 8, NULL);
  lua_rawgetp(L, LUA_REGISTRYINDEX, &heard);
  lua_pushstring(L, own ? events[ar->event] : "back");
  lua_pushinteger(L, ar->currentline);
  int at = own ? code_place(ar->i_ci) : 0;
  lua_pushinteger(L, at);
  lua_pushboolean(L, at <= heard_code);
  int count = 0;
  if (own && ar->event == LUA_HOOKRET) {
    lua_getinfo(L, "r", ar);
    count = ar->ntransfer < MAX_RETURNED ? ar->ntransfer : MAX_RETURNED;
  }
  lua_pushinteger(L, count);
  for (int i = 0; i < count; i++) lua_getlocal(L, ar, ar->ftransfer + i);
  lua_call(L, 5 + count, 0);
}

/* Has the chunk `code` hear of the program that runs next. */
static int start_watch(lua_State *L, const char *code, size_t len) {
  int status = luaL_loadbufferx(L, code, len, "=steps", "t");
  if (status != LUA_OK) return status;
  lua_pushcfunction(L, watch_tell);
  lua_pushcfunction(L, watch_calls);
  lua_pushcfunction(L, watch_locals);
  status = lua_pcall(L, 3, 3, 0);
  if (status != LUA_OK) return status;
  last_line = lua_tointeger(L, -1);
  first_line = lua_tointeger(L, -2);
  lua_pop(L, 2);
  lua_rawsetp(L, LUA_REGISTRYINDEX, &heard);
  heard = L;
  lua_sethook(L, watch, LUA_MASKCALL | LUA_MASKRET | LUA_MASKLINE, 0);
  return LUA_OK;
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

PG_EXPORT int pg_run(const char *prelude, size_t prelude_len, const char *code, size_t len,
                     const char *steps, size_t steps_len) {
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
    if (status == LUA_OK && steps) status = start_watch(L, steps, steps_len);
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
