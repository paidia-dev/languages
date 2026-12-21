#include <iostream>
#include <map>
#include <string>

// Counts the words of the standard input, or greets if there are none.
int main(int argc, char *argv[]) {
  std::map<std::string, int> words;
  for (std::string word; std::cin >> word;)
    ++words[word];
  for (const auto &[word, count] : words)
    std::cout << count << ' ' << word << '\n';
  if (words.empty())
    std::cout << "Hello, " << (argc > 1 ? argv[1] : "world") << "!\n";
}
