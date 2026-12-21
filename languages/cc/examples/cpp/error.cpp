#include <algorithm>
#include <list>
#include <vector>

int main() {
  std::vector<int> numbers{3, 1, 2};
  std::ranges::sort(numbers);
  std::list<int> list{3, 1, 2};
  std::ranges::sort(list);
}
