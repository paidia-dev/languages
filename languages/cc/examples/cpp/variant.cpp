// What did the rover send? Each kind of report is told in its way.
#include <print>
#include <string>
#include <variant>
#include <vector>

struct Weather { int celsius, wind; };
struct Photo { std::string of; };
struct Stuck { int wheel; };
using Report = std::variant<Weather, Photo, Stuck>;

// One function for each kind. Take one away: the compiler minds.
template <typename... Kinds> struct Tell : Kinds... {
  using Kinds::operator()...;
};

int main() {
  std::vector<Report> reports{Weather{-63, 7}, Photo{"a dust devil"},
                              Stuck{4}};
  for (const Report& report : reports)
    std::visit(Tell{
        [](Weather w) { std::println("{} °C, wind {} m/s", w.celsius, w.wind); },
        [](const Photo& p) { std::println("A photo of {}", p.of); },
        [](Stuck s) { std::println("Help! Wheel {} is stuck.", s.wheel); },
    }, report);
}
