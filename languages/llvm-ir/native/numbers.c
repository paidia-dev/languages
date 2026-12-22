// Whole numbers of each width, floating point, and the mathematics library.
#include <math.h>
#include <stdint.h>
#include <stdio.h>

__attribute__((noinline)) static uint64_t mix(uint64_t x) {
  x ^= x >> 33;
  x *= 0xff51afd7ed558ccdULL;
  return x ^ x >> 29;
}
__attribute__((noinline)) static __int128 wide(int64_t a, int64_t b) { return (__int128)a * b; }

int main(void) {
  uint64_t h = 1;
  for (int i = 0; i < 1000; i++) h = mix(h + i);
  printf("%016lx\n", h);
  __int128 p = wide(INT64_MAX, -3);
  printf("%lx %lx\n", (uint64_t)(p >> 64), (uint64_t)p);
  double x = 0.5;
  printf("%.17g %.17g %.17g %.17g\n", sqrt(2), floor(-x), fabs(-x), fmod(7.5, 2));
  printf("%.6f %.6f %.6f %.6f\n", sin(1), exp(1), log(10), pow(2, 0.5));
  printf("%d %d %d\n", __builtin_popcountll(h), __builtin_clz(77), __builtin_ctz(80));
  float f = 1.0f / 3;
  printf("%.9g %d %ld\n", f, (int)-2.9, lround(2.5));
  int64_t q = -17;
  printf("%ld %ld %d\n", q / 5, q % 5, (int)(q >> 1));
  printf("%d %d %d\n", isnan(NAN) != 0, 1.0 / 0.0 > 1e308, signbit(-0.0) != 0);
}
