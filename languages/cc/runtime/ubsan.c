/*
 * The runtime of clang's UndefinedBehaviorSanitizer for a program of the C and C++ packages:
 * the handlers `-fsanitize=undefined` calls, in the form that does not return. Each tells the
 * host what the program did and where, in the words of LLVM's own runtime (compiler-rt's
 * lib/ubsan, which has no WASI port), and ends the program: what it would do next has no
 * meaning. The host shows it (../program.ts). The data structures are the sanitizer's interface
 * (ubsan_handlers.h, ubsan_value.h).
 *
 * library.c ends a program the same way, by `__playground_stop`. `flush` is for the host, which
 * wants what was printed before anything else it shows.
 */
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

struct place {
  const char *file;
  uint32_t line, column;
};

struct type {
  uint16_t kind; /* 0 an integer, 1 a floating-point type, 2 a _BitInt, 0xffff another */
  uint16_t info; /* an integer: its width's logarithm, then a bit for signed; a float: its width */
  char name[];
};

/* A value of at most 32 bits, or a pointer to a wider one. */
typedef uintptr_t value;

__attribute__((import_module("playground"), import_name("undefined"))) void
host_undefined(const char *file, uint32_t line, uint32_t column, const char *message);

static _Noreturn void report(const struct place *at, const char *format, ...) {
  char message[1024];
  va_list arguments;
  va_start(arguments, format);
  vsnprintf(message, sizeof message, format, arguments);
  va_end(arguments);
  if (at && at->file)
    host_undefined(at->file, at->line, at->column, message);
  else
    host_undefined("", 0, 0, message);
  _exit(1);
}

_Noreturn void __playground_stop(const char *message);
_Noreturn void __playground_stop(const char *message) { report(0, "%s", message); }

__attribute__((export_name("flush"))) void __playground_flush(void) { fflush(stdout); }

struct text {
  char is[64];
};

static int is_signed(const struct type *type) { return type->info & 1; }
static unsigned width(const struct type *type) { return 1u << (type->info >> 1); }

static __int128 integer(const struct type *type, value given) {
  unsigned bits = width(type);
  if (bits > 64)
    return *(const __int128 *)given;
  uint64_t raw = bits > 32 ? *(const uint64_t *)given : given;
  if (!is_signed(type))
    return bits == 64 ? raw : raw & ((1ull << bits) - 1);
  return (int64_t)(raw << (64 - bits)) >> (64 - bits);
}

static struct text show(const struct type *type, value given) {
  struct text text;
  if (type->kind == 1) {
    double number = 0;
    if (type->info == 32)
      memcpy(&number, &(double){*(float *)&given}, sizeof number);
    else if (type->info == 64)
      number = *(const double *)given;
    else if (type->info == 128)
      number = (double)*(const long double *)given;
    snprintf(text.is, sizeof text.is, "%g", number);
    return text;
  }
  if (type->kind != 0 && type->kind != 2) {
    strcpy(text.is, "<unknown>");
    return text;
  }
  __int128 number = integer(type, given);
  int negative = is_signed(type) && number < 0;
  unsigned __int128 rest = negative ? -(unsigned __int128)number : (unsigned __int128)number;
  char *at = text.is + sizeof text.is;
  *--at = 0;
  do
    *--at = '0' + (int)(rest % 10);
  while (rest /= 10);
  if (negative)
    *--at = '-';
  memmove(text.is, at, strlen(at) + 1);
  return text;
}

/* `name` for the check that goes on after a report, never called: the host compiles with
   `-fno-sanitize-recover`. */
#define HANDLER(name) _Noreturn void __ubsan_handle_##name##_abort
#define HANDLER_LAST(name) _Noreturn void __ubsan_handle_##name

struct typed {
  struct place at;
  const struct type *type;
};
struct typed_twice {
  struct place at;
  const struct type *left, *right;
};

struct access {
  struct place at;
  const struct type *type;
  uint8_t alignment, kind;
};
HANDLER(type_mismatch_v1)(const struct access *data, value pointer) {
  static const char *const kinds[] = {
      "load of", "store to", "reference binding to", "member access within",
      "member call on", "constructor call on", "downcast of", "downcast of", "upcast of",
      "cast to virtual base of", "_Nonnull binding to", "dynamic operation on"};
  const char *kind = data->kind < sizeof kinds / sizeof *kinds ? kinds[data->kind] : "use of";
  uintptr_t alignment = (uintptr_t)1 << data->alignment;
  if (!pointer)
    report(&data->at, "%s null pointer of type %s", kind, data->type->name);
  if (pointer & (alignment - 1))
    report(&data->at,
           "%s misaligned address %p for type %s, which requires %zu byte alignment", kind,
           (void *)pointer, data->type->name, alignment);
  report(&data->at, "%s address %p with insufficient space for an object of type %s", kind,
         (void *)pointer, data->type->name);
}

struct assumption {
  struct place at, assumed;
  const struct type *type;
};
HANDLER(alignment_assumption)
(const struct assumption *data, value, value alignment, value) {
  report(&data->at, "assumption of %zu byte alignment for pointer of type %s failed",
         (size_t)alignment, data->type->name);
}

static _Noreturn void overflow(const struct typed *data, value left, const char *operator,
                               value right) {
  report(&data->at, "%s integer overflow: %s %s %s cannot be represented in type %s",
         is_signed(data->type) ? "signed" : "unsigned", show(data->type, left).is, operator,
         show(data->type, right).is, data->type->name);
}
HANDLER(add_overflow)(const struct typed *data, value left, value right) {
  overflow(data, left, "+", right);
}
HANDLER(sub_overflow)(const struct typed *data, value left, value right) {
  overflow(data, left, "-", right);
}
HANDLER(mul_overflow)(const struct typed *data, value left, value right) {
  overflow(data, left, "*", right);
}
HANDLER(negate_overflow)(const struct typed *data, value given) {
  report(&data->at, "negation of %s cannot be represented in type %s",
         show(data->type, given).is, data->type->name);
}
HANDLER(divrem_overflow)(const struct typed *data, value left, value right) {
  if (data->type->kind != 1 && is_signed(data->type) && integer(data->type, right) == -1)
    report(&data->at, "division of %s by -1 cannot be represented in type %s",
           show(data->type, left).is, data->type->name);
  report(&data->at, "division by zero");
}

HANDLER(shift_out_of_bounds)(const struct typed_twice *data, value left, value right) {
  __int128 by = integer(data->right, right);
  if (is_signed(data->right) && by < 0)
    report(&data->at, "shift exponent %s is negative", show(data->right, right).is);
  if (by >= width(data->left))
    report(&data->at, "shift exponent %s is too large for %u-bit type %s",
           show(data->right, right).is, width(data->left), data->left->name);
  if (is_signed(data->left) && integer(data->left, left) < 0)
    report(&data->at, "left shift of negative value %s", show(data->left, left).is);
  report(&data->at, "left shift of %s by %s places cannot be represented in type %s",
         show(data->left, left).is, show(data->right, right).is, data->left->name);
}

HANDLER(out_of_bounds)(const struct typed_twice *data, value index) {
  report(&data->at, "index %s out of bounds for type %s", show(data->right, index).is,
         data->left->name);
}
HANDLER(local_out_of_bounds)(void) { report(0, "access out of bounds"); }

HANDLER_LAST(builtin_unreachable)(const struct place *at) {
  report(at, "execution reached an unreachable program point");
}
HANDLER_LAST(missing_return)(const struct place *at) {
  report(at, "execution reached the end of a value-returning function without returning a value");
}

HANDLER(vla_bound_not_positive)(const struct typed *data, value bound) {
  report(&data->at, "variable length array bound evaluates to non-positive value %s",
         show(data->type, bound).is);
}
HANDLER(float_cast_overflow)(const struct typed_twice *data, value from) {
  report(&data->at, "%s is outside the range of representable values of type %s",
         show(data->left, from).is, data->right->name);
}
HANDLER(load_invalid_value)(const struct typed *data, value given) {
  report(&data->at, "load of value %s, which is not a valid value for type %s",
         show(data->type, given).is, data->type->name);
}

struct builtin {
  struct place at;
  uint8_t kind;
};
HANDLER(invalid_builtin)(const struct builtin *data) {
  if (data->kind == 2)
    report(&data->at, "assumption is violated during execution");
  report(&data->at, "passing zero to %s, which is not a valid argument",
         data->kind == 0 ? "__builtin_ctz()" : "__builtin_clz()");
}

HANDLER(nonnull_return_v1)(const struct place *, const struct place *at) {
  report(at, "null pointer returned from function declared to never return null");
}
struct argument {
  struct place at, attribute;
  int index;
};
HANDLER(nonnull_arg)(const struct argument *data) {
  report(&data->at, "null pointer passed as argument %d, which is declared to never be null",
         data->index);
}

HANDLER(pointer_overflow)(const struct place *at, value base, value result) {
  if (!base && !result)
    report(at, "applying zero offset to null pointer");
  if (!base)
    report(at, "applying non-zero offset %zu to null pointer", (size_t)result);
  if (!result)
    report(at, "applying non-zero offset to non-null pointer %p produced null pointer",
           (void *)base);
  report(at, "pointer index expression with base %p overflowed to %p", (void *)base,
         (void *)result);
}
