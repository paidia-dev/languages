#include <iostream>
#include <stdexcept>
#include <string>

// Says when it is made and when it goes: also when an exception passes.
class Guard {
  std::string name;

public:
  explicit Guard(std::string name) : name(std::move(name)) {
    std::cout << "enter " << this->name << '\n';
  }
  ~Guard() { std::cout << "leave " << name << '\n'; }
  Guard(const Guard &) = delete;
  Guard &operator=(const Guard &) = delete;
};

int parse(const std::string &text) {
  Guard guard("parse(" + text + ")");
  return std::stoi(text);
}

int main() {
  for (const char *text : {"42", "forty-two"}) {
    try {
      int number = parse(text);
      std::cout << "read " << number << '\n';
    } catch (const std::invalid_argument &error) {
      std::cout << "not a number: " << text << '\n';
    }
  }
}
