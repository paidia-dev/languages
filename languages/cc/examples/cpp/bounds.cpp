#include <iostream>
#include <string>
#include <vector>

int main() {
  std::vector<std::string> planets{"Mercury", "Venus", "Earth", "Mars"};
  // One step too many: `<=` reads past the end of the vector.
  for (std::size_t i = 0; i <= planets.size(); i++)
    std::cout << i + 1 << ". " << planets[i] << '\n';
}
