// Which picture do these stars make? Look for the belt.
#include <fstream>
#include "sky.hpp"

int main() {
  std::ifstream file("stars.txt");
  std::vector<Star> stars;
  for (Star star; file >> star;)
    stars.push_back(star);
  draw(stars);
}
