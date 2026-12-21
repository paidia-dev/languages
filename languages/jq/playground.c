/*
 * jq as one WebAssembly module with no JavaScript glue (built by
 * modules/languages/jq.nix with Emscripten, STANDALONE_WASM): what the
 * package's two workers need, over jq's own sources.
 *
 *   pg_run(argc, argv)  the `jq` command itself, jq's main.c whole; it ends
 *                       with exit(), which reaches the host as proc_exit
 *   pg_check(filter)    compiles a filter as the command does and runs
 *                       nothing: the diagnostics worker
 *
 * Both keep the messages of a filter that does not compile, one after the
 * other, each ended by a NUL: `pg_text` is their address and `pg_length`
 * their length.
 */
#include <stdlib.h>
#include <string.h>
#include "jq.h"

#define PG_EXPORT __attribute__((used, visibility("default")))

static char *text = NULL;
static size_t text_len = 0;

static void collect(void *data, jv message) {
  (void)data;
  if (jv_get_kind(message) != JV_KIND_STRING) message = jv_dump_string(message, 0);
  size_t length = (size_t)jv_string_length_bytes(jv_copy(message));
  char *grown = realloc(text, text_len + length + 1);
  if (grown) {
    text = grown;
    memcpy(text + text_len, jv_string_value(message), length);
    text_len += length;
    text[text_len++] = '\0';
  }
  jv_free(message);
}

static int compile(jq_state *jq, const char *filter, jv args) {
  jq_set_error_cb(jq, collect, NULL);
  int compiled = jq_compile_args(jq, filter, args);
  jq_set_error_cb(jq, NULL, NULL);
  return compiled;
}

/* The command prints a filter's messages; here it keeps them, apart from what the filter prints. */
#define jq_compile_args compile
#define main jq_main
#include "main.c"
#undef main
#undef jq_compile_args

PG_EXPORT int pg_run(int argc, char **argv) { return jq_main(argc, argv); }

PG_EXPORT void pg_check(const char *filter) {
  text_len = 0;
  jq_state *jq = jq_init();
  if (!jq) return;
  /* What the command gives every filter: $ARGS, and where it would look for modules. */
  jq_set_attr(jq, jv_string("JQ_LIBRARY_PATH"), jv_array());
  jq_set_attr(jq, jv_string("JQ_ORIGIN"), jv_string("/"));
  jq_set_attr(jq, jv_string("PROGRAM_ORIGIN"), jv_string("/"));
  jv args = JV_OBJECT(jv_string("positional"), jv_array(), jv_string("named"), jv_object());
  compile(jq, filter,
          JV_OBJECT(jv_string("ARGS"), args, jv_string("JQ_BUILD_CONFIGURATION"),
                    jv_string(JQ_CONFIG)));
  jq_teardown(&jq);
}

PG_EXPORT const char *pg_text(void) { return text; }
PG_EXPORT int pg_length(void) { return (int)text_len; }
