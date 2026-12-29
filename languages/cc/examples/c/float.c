// What does a computer keep when you write 0.1?
#include <stdio.h>

union number {
  float value;
  struct { // the same 32 bits, taken apart
    unsigned fraction : 23, exponent : 8, sign : 1;
  } bits;
};

void show(float value) {
  union number x = {value};
  printf("%g is kept as %.17g\n", value, value);
  printf("\033[31m%b \033[33m%08b \033[36m%023b\033[m\n",
         x.bits.sign, x.bits.exponent, x.bits.fraction);
}

int main(void) {
  show(0.5);
  show(-1);
  show(100);
  show(0.1);

  float sum = 0;
  for (int i = 0; i < 10; i++)
    sum += 0.1f;
  printf("Ten times 0.1 is %.8f.\n", sum);
}
