// Clocks and times: structures that the library fills, over bytes that were there before.
#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <time.h>

static double now(void) {
  struct timeval t;
  memset(&t, -1, sizeof t);
  gettimeofday(&t, 0);
  return t.tv_sec + t.tv_usec / 1e6;
}

int main(void) {
  clock_t begun = clock();
  double from = now();
  volatile double sum = 0;
  for (int i = 0; i < 1000000; i++) sum += i;
  double seconds = (double)(clock() - begun) / CLOCKS_PER_SEC, passed = now() - from;
  printf("%d %d %d\n", begun != -1, seconds >= 0 && seconds < 60, passed >= 0 && passed < 60);

  struct timeval *two = malloc(2 * sizeof *two);
  memset(two, 0x99, 2 * sizeof *two);
  gettimeofday(two + 1, 0);
  printf("%d %d\n", two[1].tv_usec >= 0 && two[1].tv_usec < 1000000,
         two[0].tv_usec == (long)0x9999999999999999);

  time_t of = 1700000000;
  struct tm day;
  memset(&day, 1, sizeof day);
  gmtime_r(&of, &day);
  char text[64];
  strftime(text, sizeof text, "%A %Y-%m-%d %H:%M:%S %j", &day);
  printf("%s %d %ld\n", text, day.tm_isdst, day.tm_gmtoff);
  day.tm_mon += 14;
  printf("%ld\n", timegm(&day));

  struct timespec at = {-1, -1}, wait = {0, 2000000};
  int right = clock_gettime(CLOCK_MONOTONIC, &at);
  printf("%d %d %d\n", right, at.tv_nsec >= 0 && at.tv_nsec < 1000000000, nanosleep(&wait, 0));
  printf("%d\n", labs(time(0) - (long)from) < 60);
}
