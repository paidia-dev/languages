// What does an object hold beside its members? "Memory layout" draws
// the pointer to its virtual functions, its base, and empty bytes.
#include <print>
#include <string>

class Sensor {
 public:
  virtual ~Sensor() = default;
  virtual double read() const = 0;

 protected:
  bool on = true;
};

class Thermometer : public Sensor {
 public:
  explicit Thermometer(double celsius) : celsius(celsius) {}
  double read() const override { return on ? celsius + offset : 0; }

 private:
  float offset = -0.5;
  double celsius;
  std::string place = "attic";
};

int main() {
  const Thermometer thermometer{21.4};
  std::println("It is {:.1f} °C.", thermometer.read());
  std::println("A Sensor has {} bytes,", sizeof(Sensor));
  std::println("a Thermometer {}.", sizeof thermometer);
}
