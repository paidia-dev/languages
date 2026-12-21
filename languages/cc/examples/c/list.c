#include <stdio.h>
#include <stdlib.h>

struct node {
  int value;
  struct node *next;
};

/* Puts a value in front of a list and gives the new list. */
struct node *push(struct node *list, int value) {
  struct node *node = malloc(sizeof *node);
  if (!node)
    abort();
  *node = (struct node){.value = value, .next = list};
  return node;
}

struct node *reverse(struct node *list) {
  struct node *reversed = nullptr;
  while (list) {
    struct node *next = list->next;
    list->next = reversed;
    reversed = list;
    list = next;
  }
  return reversed;
}

void show(const struct node *list) {
  for (; list; list = list->next)
    printf("%d -> ", list->value);
  puts("end");
}

int main(void) {
  struct node *list = nullptr;
  for (int i = 1; i <= 4; i++)
    list = push(list, i * i);
  show(list);
  list = reverse(list);
  show(list);
  while (list) {
    struct node *next = list->next;
    free(list);
    list = next;
  }
}
