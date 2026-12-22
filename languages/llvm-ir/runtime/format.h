/*
 * What is wrong with a call of `printf' or its like: the format asks for a value of another type
 * than the call passes, or for one more. The library would print bytes that mean nothing, here as on
 * any machine. For the compiled program (program.c) and for LLVM's interpreter
 * (modules/languages/_llvm-ir/llubi.patch).
 *
 * A letter stands for the type of each value: `b' i8, `s' i16, `i' i32, `l' i64, `f' float,
 * `d' double, `L' fp128, `p' a pointer, `w' one in a text whose wide characters have two bytes, where
 * they have four here, `?' another one.
 */
#pragma once

#include <stdbool.h>
#include <stdio.h>
#include <string.h>

static inline char letter_of_integer(unsigned bits) {
  return bits == 8 ? 'b' : bits == 16 ? 's' : bits == 32 ? 'i' : bits == 64 ? 'l' : '?';
}
static inline char letter_of_float(unsigned bits) {
  return bits == 32 ? 'f' : bits == 64 ? 'd' : bits == 128 ? 'L' : '?';
}

static inline const char *format_type(char letter) {
  return letter == 'b'   ? "an i8"
         : letter == 's' ? "an i16"
         : letter == 'i' ? "an i32"
         : letter == 'l' ? "an i64"
         : letter == 'f' ? "a float; C passes a double"
         : letter == 'd' ? "a double"
         : letter == 'L' ? "an fp128"
         : letter == 'p' ? "a pointer"
         : letter == 'w' ? "a pointer, and a wide character has two bytes in this text"
                         : "a value of a type C has not";
}

/*
 * Whether a directive reads a value of the type `passed': `size' is where the letters for its size
 * are, `what' the letter for what it prints. `wide': `long', `size_t' and pointers have 64 bits.
 */
static inline bool format_fits(const char *size, char what, char passed, bool wide) {
  if (what == 'c' || strchr("diouxXbB", what)) {
    if (*size == 'q' || *size == 'j' || (*size == 'l' && size[1] == 'l'))
      return passed == 'l';
    if (*size && strchr("lzt", *size) && what != 'c')
      return passed == (wide ? 'l' : 'i');
    // It reads no more than the low bits of these.
    return passed == 'i' || (passed == 'b' && (what == 'c' || (*size == 'h' && size[1] == 'h'))) ||
           (passed == 's' && *size == 'h');
  }
  if (strchr("aAeEfFgG", what))
    return passed == (*size == 'L' ? 'L' : 'd');
  if (passed == 'w')
    return what != 'S' && *size != 'l';
  return passed == (what == 'C' ? 'i' : 'p');
}

/* Says that the directive from `start' to `end' does not fit the value of the type `passed'. */
static inline bool format_unfit(const char *start, const char *end, char passed, char *message,
                                size_t room) {
  const int length = (int)(end - start);
  if (passed)
    snprintf(message, room, "the format has `%.*s` where the call passes %s", length, start,
             format_type(passed));
  else
    snprintf(message, room, "the format has `%.*s`, but the call passes no value for it", length,
             start);
  return true;
}

/*
 * Writes the first mistake into `message', and says whether there is one. A format that numbers its
 * values (`%2$d') is left to the library.
 */
static inline bool format_error(const char *types, const char *format, bool wide, char *message,
                                size_t room) {
  while ((format = strchr(format, '%'))) {
    const char *start = format++;
    for (; *format && strchr("-+ #0'123456789.*$", *format); format++) {
      if (*format == '$')
        return false;
      if (*format != '*')
        continue;
      if (*types != 'i')
        return format_unfit(start, format + 1, *types, message, room);
      types++;
    }
    const char *size = format;
    while (*format && strchr("hlqLjzt", *format))
      format++;
    const char what = *format;
    // A directive the library does not know: it says so by its result, and prints no more.
    if (!what || !strchr("%mdiouxXbBcCsSpnaAeEfFgG", what))
      return false;
    format++;
    if (what == '%' || what == 'm')
      continue;
    if (!format_fits(size, what, *types, wide))
      return format_unfit(start, format, *types, message, room);
    types++;
  }
  return false;
}
