// The entry points of minizinc.wasm: the `minizinc' command, as minizinc.cpp has it, for a run that
// is started with --json-stream, and `pg_check', which only reads a model.
//
// What MiniZinc writes to standard output goes to `Module.event', if it is a message of the JSON
// stream, and to standard output otherwise. An error goes both ways: as a message, for the marks in
// the editor, and to standard error, in the words of the command without --json-stream.
//
// `getrusage' of the C library is defined here, as Emscripten's always gives the same time: Cbc
// reads its limit by it.
#include <minizinc/solver.hh>

#include <emscripten.h>
#include <emscripten/heap.h>
#include <iostream>
#include <memory>
#include <streambuf>
#include <string>
#include <sys/resource.h>
#include <vector>

using namespace MiniZinc;

EM_JS(void, pg_event, (char const *text, size_t length), { Module["event"](UTF8ToString(text, length)); })

namespace {

/// Takes the lines of a stream apart.
class Lines : public std::streambuf {
public:
  explicit Lines(std::streambuf* text) : _text(text) {}
  /// Sends what is no whole line.
  void rest() {
    _text->sputn(_line.data(), static_cast<std::streamsize>(_line.size()));
    _text->pubsync();
    _line.clear();
  }

protected:
  int_type overflow(int_type c) override {
    if (c != traits_type::eof()) {
      char const u = traits_type::to_char_type(c);
      take(&u, 1);
    }
    return traits_type::not_eof(c);
  }
  std::streamsize xsputn(char const* s, std::streamsize n) override {
    take(s, n);
    return n;
  }

private:
  void take(char const* s, std::streamsize n) {
    for (std::streamsize i = 0; i < n; ++i) {
      if (s[i] != '\n') {
        continue;
      }
      _line.append(s, i);
      if (_line.compare(0, 10, "{\"type\": \"") == 0) {
        pg_event(_line.data(), _line.size());
      } else {
        _line += '\n';
        rest();
      }
      _line.clear();
      s += i + 1;
      n -= i + 1;
      i = -1;
    }
    _line.append(s, n);
  }

  std::streambuf* _text;
  std::string _line;
};

/// Runs the command and hands `solver' back, which holds the model. Whether it failed.
bool command(std::vector<std::string> const& args, std::unique_ptr<MznSolver>& solver) {
  std::streambuf* const text = std::cout.rdbuf();
  Lines lines(text);
  std::cout.rdbuf(&lines);
  Timer time;
  bool failed = true;
  try {
    solver = std::make_unique<MznSolver>(std::cout, std::cerr, time);
    failed = solver->run(args, "", "minizinc") == SolverInstance::ERROR;
  } catch (Exception const& e) {
    e.print(std::cerr);
    e.json(std::cout);
  } catch (std::bad_alloc const&) {
    std::cerr << "Error: out of memory\n";
  } catch (std::exception const& e) {
    std::cerr << "Error: " << e.what() << '\n';
  }
  std::cerr.flush();
  lines.rest();
  std::cout.rdbuf(text);
  return failed;
}

}  // namespace

int main(int argc, const char** argv) {
  std::unique_ptr<MznSolver> solver;
  bool const failed = command({argv + 1, argv + argc}, solver);
  // The worker ends with the command: the model is not taken apart first.
  (void)solver.release();
  return failed ? EXIT_FAILURE : EXIT_SUCCESS;
}

extern "C" int getrusage(int, struct rusage* usage) {
  static double const loaded = emscripten_get_now();
  double const ms = emscripten_get_now() - loaded;
  *usage = {};
  usage->ru_utime.tv_sec = static_cast<time_t>(ms / 1000);
  usage->ru_utime.tv_usec = static_cast<suseconds_t>((ms - 1000.0 * static_cast<double>(usage->ru_utime.tv_sec)) * 1000);
  return 0;
}

/// Reads /model.mzn without its data; how much memory the module has then.
extern "C" EMSCRIPTEN_KEEPALIVE size_t pg_check() {
  std::unique_ptr<MznSolver> solver;
  command({"--json-stream", "--model-check-only", "/model.mzn"}, solver);
  return emscripten_get_heap_size();
}
