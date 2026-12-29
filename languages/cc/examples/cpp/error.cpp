// Texts in quotes are plain arrays, and + does not join those.
// Make a std::string of one of them: "SOS"s
#include <iostream>
#include <string>

using namespace std::string_literals;

int main() {
  std::string signal = "SOS" + " from the lifeboat";
  std::cout << signal << '\n';
}
