// An airlock whose door always closes, also when all goes wrong.
#include <print>
#include <stdexcept>

class Airlock {
 public:
  Airlock() { std::println("  The door opens."); }
  ~Airlock() { std::println("  The door closes."); } // Nobody calls it.
};

void walk(int metres) {
  Airlock airlock;
  if (metres > 50) throw std::runtime_error("The rope is too short!");
  std::println("  Out and back again.");
}

int main() {
  for (int metres : {20, 80}) {
    std::println("A walk of {} m", metres);
    try {
      walk(metres);
    } catch (const std::runtime_error& error) {
      std::println("  {}", error.what());
    }
  }
}
