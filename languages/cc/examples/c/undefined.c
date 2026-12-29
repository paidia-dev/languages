// Old computers count the seconds since 1970 in 32 bits. What comes
// after the last number that fits?
#include <stdio.h>
#include <time.h>

int main(void) {
  for (int seconds = 2147483645;; seconds++) {
    time_t now = seconds;
    char text[20];
    strftime(text, sizeof text, "%Y-%m-%d %H:%M:%S", gmtime(&now));
    puts(text);
  }
}
