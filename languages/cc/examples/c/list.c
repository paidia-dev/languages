// A message from Mars goes from station to station.
#include <stdio.h>

struct station {
  const char *name;
  struct station *next; // All that a station knows of the way
};

// Puts in a station after another: two pointers change, nothing moves.
void insert(struct station *before, struct station *extra) {
  extra->next = before->next;
  before->next = extra;
}

void show(const struct station *station) {
  for (; station; station = station->next)
    printf("%s%s", station->name, station->next ? " → " : "\n");
}

int main(void) {
  struct station earth = {"Earth", nullptr};
  struct station orbiter = {"Orbiter", &earth};
  struct station rover = {"Rover", &orbiter};
  show(&rover);

  struct station relay = {"Relay", nullptr};
  insert(&orbiter, &relay);
  show(&rover);
}
