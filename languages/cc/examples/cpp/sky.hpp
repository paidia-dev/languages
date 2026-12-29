#pragma once
#include <istream>
#include <string>
#include <vector>

struct Star {
  std::string name;
  double east, north;  // degrees of right ascension and of declination
  double magnitude;    // the smaller, the brighter

  friend std::istream& operator>>(std::istream& in, Star& star) {
    return in >> star.name >> star.east >> star.north >> star.magnitude;
  }
};

void draw(const std::vector<Star>& stars);
