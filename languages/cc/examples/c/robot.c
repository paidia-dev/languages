#include "robot.h"

// Paints each place it comes to. A wall holds it back.
void walk(struct robot *robot, char direction, int steps) {
  while (steps-- > 0) {
    if (direction == 'N' && robot->y > 0) robot->y--;
    if (direction == 'S' && robot->y < HEIGHT - 1) robot->y++;
    if (direction == 'W' && robot->x > 0) robot->x--;
    if (direction == 'E' && robot->x < WIDTH - 1) robot->x++;
    robot->painted[robot->y][robot->x] = true;
  }
}
