/*
 * The entry point of the playground's Ruby, in place of Ruby's main.c.
 *
 * `_start` runs `ruby` as Ruby's own main does: options, script, exit. With
 * the first argument `--serve`, it runs the script that the remaining
 * arguments name and returns without ending Ruby; the script has defined
 * `$pg_call`, a proc from string to string, that `pg_call` then calls as
 * often as the host likes.
 *
 * `pg_alloc(n)` gives a buffer for the request; `pg_call(n)` answers it with
 * the length of the answer at `pg_answer()`, or `-length - 1` if the proc
 * raised (the answer is then the message). Either address is 0 when memory
 * is out.
 *
 * Every entry goes through `rb_wasm_rt_start` (wasm/runtime.c), the loop
 * that Asyncify's setjmp, stack scanning and fibers unwind to.
 */
#undef RUBY_EXPORT
#include "ruby.h"
#include "ruby/encoding.h"
#include <locale.h>
#include <stdlib.h>
#include <string.h>

RUBY_GLOBAL_SETUP

#define EXPORT(name) __attribute__((export_name(#name)))

static char *request;
static char *answer;
static long answer_length;
static int answered;

static int
run_main(int argc, char **argv)
{
    RUBY_INIT_STACK;
    ruby_init();
    return ruby_run_node(ruby_options(argc, argv));
}

static int
serve_main(int argc, char **argv)
{
    RUBY_INIT_STACK;
    ruby_init();
    return ruby_exec_node(ruby_options(argc, argv));
}

int
main(int argc, char **argv)
{
    int serve = argc > 1 && strcmp(argv[1], "--serve") == 0;
    setlocale(LC_CTYPE, "");
    if (serve) {
        argv[1] = argv[0];
        argv++;
        argc--;
    }
    ruby_sysinit(&argc, &argv);
    return ruby_start_main(serve ? serve_main : run_main, argc, argv);
}

EXPORT(pg_alloc) char *
pg_alloc(int size)
{
    free(request);
    return request = malloc(size > 0 ? size : 1);
}

EXPORT(pg_answer) char *
pg_answer(void)
{
    return answer;
}

static VALUE
call(VALUE length)
{
    VALUE text = rb_utf8_str_new(request, (long)length);
    return rb_String(rb_funcall(rb_gv_get("$pg_call"), rb_intern("call"), 1, text));
}

static VALUE
describe(VALUE error)
{
    return rb_String(rb_funcall(error, rb_intern("full_message"), 0));
}

static int
call_main(int length, char **argv)
{
    int state = 0;
    VALUE text = rb_protect(call, (VALUE)length, &state);
    answered = state == 0;
    if (state) {
        VALUE error = rb_errinfo();
        rb_set_errinfo(Qnil);
        text = rb_protect(describe, error, &state);
        if (state) {
            rb_set_errinfo(Qnil);
            text = rb_utf8_str_new_cstr("the call failed");
        }
    }
    free(answer);
    answer_length = RSTRING_LEN(text);
    answer = malloc(answer_length > 0 ? answer_length : 1);
    if (answer) memcpy(answer, RSTRING_PTR(text), answer_length);
    RB_GC_GUARD(text);
    return 0;
}

EXPORT(pg_call) int
pg_call(int length)
{
    ruby_start_main(call_main, length, NULL);
    return answered ? (int)answer_length : -(int)answer_length - 1;
}
