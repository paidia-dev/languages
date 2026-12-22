// Signals that a program sends to itself, with `sigaction' and its flags.
#define _GNU_SOURCE
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void got(int number) { printf("got %d\n", number); }
static void told(int number, siginfo_t *info, void *context) {
  printf("told %d %d\n", number, info->si_signo);
  raise(SIGTERM);
  puts("which waits");
}
static void aborted(int number) {
  printf("aborted %d\n", number);
  exit(3);
}

int main(void) {
  struct sigaction act, old;
  memset(&act, 0, sizeof act);
  act.sa_handler = got;
  act.sa_flags = SA_RESETHAND;
  sigemptyset(&act.sa_mask);
  sigaddset(&act.sa_mask, SIGINT);
  printf("%d\n", sigaction(SIGUSR2, &act, 0));
  memset(&old, -1, sizeof old);
  sigaction(SIGUSR2, 0, &old);
  printf("%d %d %d %d\n", old.sa_handler == got, (old.sa_flags & SA_RESETHAND) != 0,
         sigismember(&old.sa_mask, SIGINT), sigismember(&old.sa_mask, SIGHUP));
  raise(SIGUSR2);
  sigaction(SIGUSR2, 0, &old);
  printf("%d\n", old.sa_handler == SIG_DFL);

  act.sa_sigaction = told;
  act.sa_flags = SA_SIGINFO;
  sigaddset(&act.sa_mask, SIGTERM);
  sigaction(SIGUSR1, &act, 0);
  signal(SIGTERM, got);
  raise(SIGUSR1);

  sigset_t set, before;
  sigemptyset(&set);
  sigaddset(&set, SIGTERM);
  sigprocmask(SIG_BLOCK, &set, &before);
  raise(SIGTERM);
  puts("blocked");
  sigprocmask(SIG_SETMASK, &before, 0);

  signal(SIGABRT, aborted);
  abort();
}
