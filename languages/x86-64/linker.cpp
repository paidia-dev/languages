// linker.wasm, for the objects that NASM makes: an object file goes in, the program comes out. The
// caller is nasm.ts.
#include "link.h"

namespace {
std::string Object, Answer;
Linked Result;
} // namespace

#define EXPORT(type, name, parameters) \
  extern "C" __attribute__((export_name(#name))) type name parameters
/// Room for an object of `Size` bytes.
EXPORT(char *, room, (size_t Size)) {
  Object.resize(Size);
  return Object.data();
}
EXPORT(void, run, ()) {
  Answer.clear();
  Result = link({Object.data(), Object.size()});
  std::string Whole = "{" + Result.Json + "\"failures\":[";
  for (const Failure &F : Result.Failures) {
    if (Whole.back() == '}') Whole += ',';
    Whole += "{\"text\":" + quoted(F.Text);
    if (F.At) Whole += ",\"at\":" + std::to_string(*F.At);
    Whole += '}';
  }
  Answer = Whole + "]}";
}
EXPORT(const char *, answer, ()) { return Answer.data(); }
EXPORT(size_t, answerSize, ()) { return Answer.size(); }
EXPORT(const char *, file, ()) { return Result.File.data(); }
EXPORT(size_t, fileSize, ()) { return Result.File.size(); }
EXPORT(const char *, lines, ()) { return Result.Lines.data(); }
EXPORT(size_t, linesSize, ()) { return Result.Lines.size(); }
