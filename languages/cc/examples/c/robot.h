#pragma once

enum { WIDTH = 16, HEIGHT = 9 };

struct robot {
  int x, y;
  bool painted[HEIGHT][WIDTH];
};

void walk(struct robot *robot, char direction, int steps);
