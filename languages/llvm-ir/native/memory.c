// Arrays, structures by value and in lists, and a table that grows.
#include <stdio.h>
#include <stdlib.h>

struct node {
  int key;
  struct node *left, *right;
};
struct matrix {
  double at[2][2];
};

static struct node *insert(struct node *t, int key) {
  if (!t) {
    t = calloc(1, sizeof *t);
    t->key = key;
  } else if (key < t->key)
    t->left = insert(t->left, key);
  else
    t->right = insert(t->right, key);
  return t;
}
static void walk(const struct node *t) {
  if (!t) return;
  walk(t->left);
  printf("%d ", t->key);
  walk(t->right);
}
__attribute__((noinline)) static struct matrix times(struct matrix a, struct matrix b) {
  struct matrix c = {0};
  for (int i = 0; i < 2; i++)
    for (int j = 0; j < 2; j++)
      for (int k = 0; k < 2; k++) c.at[i][j] += a.at[i][k] * b.at[k][j];
  return c;
}

int main(void) {
  struct node *tree = 0;
  unsigned seed = 12345;
  for (int i = 0; i < 10; i++) {
    seed = seed * 1103515245 + 12345;
    tree = insert(tree, seed / 65536 % 100);
  }
  walk(tree);
  puts("");
  struct matrix m = {{{1, 1}, {1, 0}}}, r = m;
  for (int i = 0; i < 9; i++) r = times(r, m);
  printf("%g %g\n", r.at[0][0], r.at[1][0]);
  size_t room = 1, used = 0;
  int *all = malloc(room * sizeof *all);
  for (int i = 2; i < 60; i++) {
    int prime = 1;
    for (size_t j = 0; j < used; j++) prime &= i % all[j] != 0;
    if (!prime) continue;
    if (used == room) all = realloc(all, (room *= 2) * sizeof *all);
    all[used++] = i;
  }
  for (size_t i = 0; i < used; i++) printf("%d ", all[i]);
  puts("");
  free(all);
}
