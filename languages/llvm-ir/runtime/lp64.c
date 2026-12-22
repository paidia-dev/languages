/*
 * The C library for a text that was written for a 64-bit Linux, where `size_t' and `long' are i64:
 * for each function of lp64.def one with the types of that system, which calls the library's own
 * (wasi-libc, whose `long' and pointers have 4 bytes). ../ir.cpp puts these names into the text.
 *
 * `printf' and its like get the types of the values as a text before the format, a letter each. A
 * format that asks for another type ends the program with a message: the value it would print has
 * no meaning, on any machine.
 */
#include <errno.h>
#include <math.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>
#include <wchar.h>

#define OF(NAME) __lp64_##NAME

/* cc/runtime/ubsan.c */
_Noreturn void __playground_stop(const char *message);
__attribute__((import_module("playground"), import_name("undefined"))) void
host_undefined(const char *file, uint32_t line, uint32_t column, const char *message);

/* What ../ir.cpp calls where it finds that the program did what LLVM leaves undefined. */
_Noreturn void __playground_undefined(int line, int column, const char *message);
_Noreturn void __playground_undefined(int line, int column, const char *message) {
  host_undefined("main.ll", line, column, message);
  _exit(1);
}

/* More than there can be stays more than there can be. */
static size_t size(uint64_t bytes) { return bytes > SIZE_MAX ? SIZE_MAX : (size_t)bytes; }

/* The arguments or the environment of `main', each pointer with 8 bytes. */
struct wide {
  char *text;
  uint32_t upper;
};
struct wide *OF(strings)(char **all);
struct wide *OF(strings)(char **all) {
  size_t count = 0;
  while (all && all[count])
    count++;
  struct wide *wide = calloc(count + 1, sizeof *wide);
  for (size_t i = 0; wide && i < count; i++)
    wide[i].text = all[i];
  return wide;
}

/* ------------------------------------------------------------------------------ memory, text */

void *OF(malloc)(uint64_t n) { return malloc(size(n)); }
void *OF(calloc)(uint64_t n, uint64_t each) { return calloc(size(n), size(each)); }
void *OF(realloc)(void *p, uint64_t n) { return realloc(p, size(n)); }
void *OF(reallocarray)(void *p, uint64_t n, uint64_t each) {
  return reallocarray(p, size(n), size(each));
}
void *OF(aligned_alloc)(uint64_t to, uint64_t n) { return aligned_alloc(size(to), size(n)); }
int OF(posix_memalign)(void **p, uint64_t to, uint64_t n) {
  return posix_memalign(p, size(to), size(n));
}
void *OF(memcpy)(void *to, const void *from, uint64_t n) { return memcpy(to, from, size(n)); }
void *OF(memmove)(void *to, const void *from, uint64_t n) { return memmove(to, from, size(n)); }
void *OF(memset)(void *to, int byte, uint64_t n) { return memset(to, byte, size(n)); }
int OF(memcmp)(const void *a, const void *b, uint64_t n) { return memcmp(a, b, size(n)); }
void *OF(memchr)(const void *in, int byte, uint64_t n) { return memchr(in, byte, size(n)); }
uint64_t OF(strlen)(const char *of) { return strlen(of); }
uint64_t OF(strnlen)(const char *of, uint64_t n) { return strnlen(of, size(n)); }
char *OF(strncpy)(char *to, const char *from, uint64_t n) { return strncpy(to, from, size(n)); }
char *OF(strncat)(char *to, const char *from, uint64_t n) { return strncat(to, from, size(n)); }
int OF(strncmp)(const char *a, const char *b, uint64_t n) { return strncmp(a, b, size(n)); }
int OF(strncasecmp)(const char *a, const char *b, uint64_t n) {
  return strncasecmp(a, b, size(n));
}
char *OF(strndup)(const char *of, uint64_t n) { return strndup(of, size(n)); }
uint64_t OF(strspn)(const char *of, const char *in) { return strspn(of, in); }
uint64_t OF(strcspn)(const char *of, const char *in) { return strcspn(of, in); }
uint64_t OF(strlcpy)(char *to, const char *from, uint64_t n) { return strlcpy(to, from, size(n)); }
uint64_t OF(strlcat)(char *to, const char *from, uint64_t n) { return strlcat(to, from, size(n)); }
uint64_t OF(strftime)(char *to, uint64_t n, const char *format, const struct tm *time) {
  return strftime(to, size(n), format, time);
}

/* ----------------------------------------------------------------- numbers, by `long long' */

int64_t OF(atol)(const char *of) { return atoll(of); }
int64_t OF(strtol)(const char *of, char **end, int base) { return strtoll(of, end, base); }
uint64_t OF(strtoul)(const char *of, char **end, int base) { return strtoull(of, end, base); }
int64_t OF(__isoc23_strtol)(const char *of, char **end, int base) { return strtoll(of, end, base); }
uint64_t OF(__isoc23_strtoul)(const char *of, char **end, int base) {
  return strtoull(of, end, base);
}
int64_t OF(__isoc23_strtoll)(const char *of, char **end, int base) {
  return strtoll(of, end, base);
}
uint64_t OF(__isoc23_strtoull)(const char *of, char **end, int base) {
  return strtoull(of, end, base);
}
int64_t OF(labs)(int64_t of) { return llabs(of); }
int64_t OF(lrint)(double of) { return llrint(of); }
int64_t OF(lround)(double of) { return llround(of); }
int64_t OF(random)(void) { return random(); }
int64_t OF(lrintf)(float of) { return llrintf(of); }
int64_t OF(lroundf)(float of) { return llroundf(of); }
/* The two numbers of a `div_t' in one register. */
uint64_t OF(div)(int of, int by) {
  div_t both = div(of, by);
  return (uint32_t)both.quot | (uint64_t)both.rem << 32;
}
lldiv_t OF(ldiv)(long long of, long long by) { return lldiv(of, by); }
uint64_t OF(wcslen)(const wchar_t *of) { return wcslen(of); }

typedef int compare(const void *, const void *);
void OF(qsort)(void *all, uint64_t n, uint64_t each, compare *by) {
  qsort(all, size(n), size(each), by);
}
void *OF(bsearch)(const void *what, const void *all, uint64_t n, uint64_t each, compare *by) {
  return bsearch(what, all, size(n), size(each), by);
}

/* --------------------------------------------------------------------------- files and time */

uint64_t OF(fread)(void *to, uint64_t each, uint64_t n, FILE *from) {
  return fread(to, size(each), size(n), from);
}
uint64_t OF(fwrite)(const void *of, uint64_t each, uint64_t n, FILE *to) {
  return fwrite(of, size(each), size(n), to);
}
int64_t OF(read)(int from, void *to, uint64_t n) { return read(from, to, size(n)); }
int64_t OF(write)(int to, const void *of, uint64_t n) { return write(to, of, size(n)); }
int64_t OF(getline)(char **line, uint64_t *room, FILE *from) {
  size_t here = size(*room);
  ssize_t length = getline(line, &here, from);
  *room = here;
  return length;
}
int OF(setvbuf)(FILE *of, char *room, int how, uint64_t n) {
  return setvbuf(of, room, how, size(n));
}
int OF(getopt)(int count, struct wide *all, const char *known) {
  static char **narrow;
  narrow = realloc(narrow, (count + 1) * sizeof *narrow);
  if (!narrow)
    return -1;
  for (int i = 0; i <= count; i++)
    narrow[i] = all[i].text;
  // Linux's says so of an option without an argument.
  optarg = 0;
  return getopt(count, narrow, known);
}
int64_t OF(ftell)(FILE *of) { return ftello(of); }
int OF(fseek)(FILE *in, int64_t to, int from) { return fseeko(in, to, from); }

/* Linux counts a million a second. */
int64_t OF(clock)(void) { return clock() / (CLOCKS_PER_SEC / 1000000); }
struct seconds {
  int64_t whole, part;
};
int OF(clock_gettime)(int which, struct seconds *to) {
  struct timespec now;
  int failed = clock_gettime(which == 0 ? CLOCK_REALTIME : CLOCK_MONOTONIC, &now);
  *to = (struct seconds){now.tv_sec, now.tv_nsec};
  return failed;
}
int OF(gettimeofday)(struct seconds *to, void *) {
  struct timeval now;
  int failed = gettimeofday(&now, 0);
  *to = (struct seconds){now.tv_sec, now.tv_usec};
  return failed;
}

/* The program's `errno', with Linux's numbers. No function sets the library's own to 0. */
static int error;
static int numbered(int number, int here) {
#define ERROR(NAME, LINUX)                                                                         \
  if (number == (here ? LINUX : NAME))                                                             \
    return here ? NAME : LINUX;
#include "errno.def"
  return number;
}
int *OF(__errno_location)(void) {
  if (errno)
    error = numbered(errno, 0);
  errno = 0;
  return &error;
}
char *OF(strerror)(int number) { return strerror(numbered(number, 1)); }
void OF(perror)(const char *what) {
  errno = numbered(*OF(__errno_location)(), 1);
  perror(what);
  errno = 0;
}

/* ------------------------------------------------------------------------------------ printf */

/* A format and its values as the library here wants them. */
struct call {
  char *format;
  char *values, *end;
};

static void put(struct call *call, const void *value, size_t bytes) {
  size_t gap = -(uintptr_t)call->end & (bytes - 1);
  memcpy(call->end + gap, value, bytes);
  call->end += gap + bytes;
}

static _Noreturn void refuse(const char *directive, int length, char type) {
  char message[200];
  const char *passed = type == 'i'   ? "an i32"
                       : type == 'l' ? "an i64"
                       : type == 'd' ? "a double"
                       : type == 'L' ? "an fp128"
                       : type == 'p' ? "a pointer"
                                     : "a value of a type C has not";
  if (type)
    snprintf(message, sizeof message, "the format has `%.*s` where the call passes %s", length,
             directive, passed);
  else
    snprintf(message, sizeof message, "the format has `%.*s`, but the call passes no value for it",
             length, directive);
  __playground_stop(message);
}

/* The next value of `at', of the type the letter names, and its bits if it is a whole number. */
static uint64_t next(char type, char **at, char bytes[16]) {
  size_t length = type == 'L' ? 16 : type == 'l' || type == 'd' ? 8 : 4;
  *at += -(uintptr_t)*at & (length - 1);
  memcpy(bytes, *at, length);
  *at += length;
  if (length == 4)
    return *(uint32_t *)bytes;
  return *(uint64_t *)bytes;
}

static struct call fit(const char *types, const char *format, va_list values) {
  char *at = (char *)values;
  // `%d' becomes `%lld' at most, and a value takes 16 bytes and as many before it.
  struct call call = {.format = malloc(2 * strlen(format) + 1),
                      .values = aligned_alloc(16, 32 * (strlen(types) + 1))};
  if (!call.format || !call.values)
    __playground_stop("no memory is left for `printf`");
  call.end = call.values;
  char *to = call.format;
  _Alignas(16) char bytes[16];
  while (*format) {
    const char *start = format;
    if (*format++ != '%') {
      *to++ = *start;
      continue;
    }
    *to++ = '%';
    for (; *format && strchr("-+ #0'123456789.*$", *format); format++) {
      if (*format == '$')
        __playground_stop("a format that numbers its values (`%1$d`) is not supported here");
      if (*format == '*') {
        if (*types != 'i' && *types != 'l')
          refuse(start, (int)(format + 1 - start), *types);
        int width = (int)next(*types++, &at, bytes);
        put(&call, &width, sizeof width);
      }
      *to++ = *format;
    }
    const char *modifier = format;
    while (*format && strchr("hlqLjzt", *format))
      format++;
    int bits = modifier == format ? 32 : *modifier != 'h' ? 64 : modifier[1] == 'h' ? 8 : 16;
    char what = *format;
    if (what)
      format++;
    if (what == '%' || what == 'm' || !what || !strchr("diouxXbBcCsSpnaAeEfFgG", what)) {
      // Nothing to pass; one the library does not know, it says so itself.
      while (modifier < format)
        *to++ = *modifier++;
      continue;
    }
    char type = *types;
    int length = (int)(format - start);
    if (!type)
      refuse(start, length, type);
    types++;
    uint64_t value = next(type, &at, bytes);
    int whole = type == 'i' || type == 'l' || type == 'p';
    if (strchr("diouxXbB", what)) {
      if (!whole)
        refuse(start, length, type);
      int sign = what == 'd' || what == 'i';
      if (type != 'l' && bits > 32)
        bits = 32;
      if (bits < 64)
        value = sign ? (uint64_t)((int64_t)(value << (64 - bits)) >> (64 - bits))
                     : value << (64 - bits) >> (64 - bits);
      put(&call, &value, 8);
      *to++ = 'l';
      *to++ = 'l';
    } else if (what == 'c' || what == 'C') {
      if (type != 'i' && type != 'l')
        refuse(start, length, type);
      put(&call, &value, 4);
      if (bits == 64)
        *to++ = 'l';
    } else if (what == 'p' && type == 'l') {
      put(&call, &value, 8);
      to = stpcpy(to, "ll");
      what = 'x';
    } else if (strchr("sSpn", what)) {
      if (type != 'p')
        refuse(start, length, type);
      put(&call, bytes, 4);
      if (bits == 64)
        to = stpcpy(to, what == 'n' ? "ll" : "l");
      else if (what == 'n' && bits < 32)
        to = stpcpy(to, bits == 8 ? "hh" : "h");
    } else {
      if (type != (*modifier == 'L' ? 'L' : 'd'))
        refuse(start, length, type);
      put(&call, bytes, type == 'L' ? 16 : 8);
      if (type == 'L')
        *to++ = 'L';
    }
    *to++ = what;
  }
  *to = 0;
  return call;
}

#define PRINT(NAME, PARAMETERS, RESULT)                                                            \
  int OF(NAME) PARAMETERS {                                                                        \
    va_list values;                                                                                \
    va_start(values, format);                                                                      \
    struct call call = fit(types, format, values);                                                 \
    int printed = RESULT;                                                                          \
    va_end(values);                                                                                \
    free(call.format);                                                                             \
    free(call.values);                                                                             \
    return printed;                                                                                \
  }
#define FITTED call.format, (va_list)call.values
PRINT(printf, (const char *types, const char *format, ...), vprintf(FITTED))
PRINT(fprintf, (const char *types, FILE *to, const char *format, ...), vfprintf(to, FITTED))
PRINT(sprintf, (const char *types, char *to, const char *format, ...), vsprintf(to, FITTED))
PRINT(snprintf, (const char *types, char *to, uint64_t room, const char *format, ...),
      vsnprintf(to, size(room), FITTED))
PRINT(dprintf, (const char *types, int to, const char *format, ...), vdprintf(to, FITTED))

/* ------------------------------------------------------------------------------------- scanf */

/* The format whose `%ld' writes the 8 bytes the text keeps for it. */
static char *widened(const char *format) {
  char *all = malloc(2 * strlen(format) + 1), *to = all;
  if (!all)
    __playground_stop("no memory is left for `scanf`");
  while (*format) {
    if ((*to++ = *format++) != '%')
      continue;
    while (*format == '*' || (*format >= '0' && *format <= '9'))
      *to++ = *format++;
    const char *modifier = format;
    while (*format && strchr("hlqLjzt", *format))
      format++;
    if (modifier < format && strchr("lqjzt", *modifier) && *format && strchr("diouxXn", *format))
      to = stpcpy(to, "ll");
    else
      while (modifier < format)
        *to++ = *modifier++;
    if (*format)
      *to++ = *format++;
  }
  *to = 0;
  return all;
}

#define SCAN(NAME, PARAMETERS, RESULT)                                                             \
  int OF(NAME) PARAMETERS {                                                                        \
    va_list places;                                                                                \
    va_start(places, format);                                                                      \
    char *wide = widened(format);                                                                  \
    int read = RESULT;                                                                             \
    va_end(places);                                                                                \
    free(wide);                                                                                    \
    return read;                                                                                   \
  }
#define SCAN_ALL(PREFIX)                                                                           \
  SCAN(PREFIX##scanf, (const char *format, ...), vscanf(wide, places))                             \
  SCAN(PREFIX##fscanf, (FILE * from, const char *format, ...), vfscanf(from, wide, places))        \
  SCAN(PREFIX##sscanf, (const char *from, const char *format, ...), vsscanf(from, wide, places))
SCAN_ALL()
SCAN_ALL(__isoc99_)
SCAN_ALL(__isoc23_)
