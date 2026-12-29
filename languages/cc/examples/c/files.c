// A robot with a brush follows route.txt: "E 15" is 15 steps east.
#include <stdio.h>
#include "robot.h"

int main(void) {
  FILE *route = fopen("route.txt", "r");
  if (!route) return 1;
  struct robot robot = {.painted[0][0] = true};
  char direction;
  int steps;
  while (fscanf(route, " %c %d", &direction, &steps) == 2)
    walk(&robot, direction, steps);
  fclose(route);
  // Send it on from here: walk(&robot, 'N', 1);

  for (int y = 0; y < HEIGHT; y++) {
    for (int x = 0; x < WIDTH; x++)
      fputs(robot.painted[y][x] ? "██" : "░░", stdout);
    puts("");
  }
}
