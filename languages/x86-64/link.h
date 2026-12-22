// Links one object file to a program (link.cpp).
#pragma once
#include "llvm/ADT/ArrayRef.h"
#include "llvm/ADT/StringRef.h"
#include <map>
#include <optional>
#include <string>
#include <vector>

/// The program's most bytes in its file, and with its zeros.
constexpr uint64_t MaxContent = 16 << 20, MaxMemory = 64 << 20;

/// Why the object does not link, and the address of what cannot be filled in.
struct Failure {
  std::string Text;
  std::optional<uint64_t> At;
};

struct Linked {
  /// `"sections":[…],"labels":[…],"entry":…,` as JSON.
  std::string Json;
  std::vector<Failure> Failures;
  /// The executable file, for Linux.
  std::vector<char> File;
  /// The section `.debug_line`, with the program's addresses in it.
  std::string Lines;
  /// Where each section starts.
  std::map<std::string, uint64_t> Base;
};

/// `Text` as a string of JSON. What is not UTF-8 goes through: the caller's decoder replaces it.
std::string quoted(llvm::StringRef Text);

Linked link(llvm::MutableArrayRef<char> Object);
