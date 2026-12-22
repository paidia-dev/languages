// The one program of the package: `flang …` is Flang's compiler without its driver, which starts
// processes (as `flang -fc1 …`), and `wasm-ld …` is lld.
#include "llvm/ADT/ArrayRef.h"
#include "llvm/Support/raw_ostream.h"

using Words = llvm::ArrayRef<const char *>;
int fc1_main(Words words, const char *name);
namespace lld::wasm {
bool link(Words, llvm::raw_ostream &, llvm::raw_ostream &, bool exitEarly, bool disableOutput);
}

int main(int count, const char **words) {
  Words all(words, count);
  if (llvm::StringRef(words[0]) == "wasm-ld")
    return !lld::wasm::link(all, llvm::outs(), llvm::errs(), true, false);
  return fc1_main(all.drop_front(), words[0]);
}
