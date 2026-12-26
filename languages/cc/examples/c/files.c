// inventory.h, inventory.c and stock.txt stand beside this program.
#include <stdio.h>
#include "inventory.h"

int main(void) {
  FILE *file = fopen("stock.txt", "r");
  if (!file) return 1;
  struct item items[10];
  size_t n = 0;
  while (n < 10 && fscanf(file, "%15s %d %lf", items[n].name, &items[n].count, &items[n].price) == 3) n++;
  fclose(file);

  for (size_t i = 0; i < n; i++) printf("%-8s%4d\n", items[i].name, items[i].count);
  printf("All of it is worth %.2f.\n", worth(n, items));
}
