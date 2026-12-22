/*
 * Where a C++ program of the package starts, and how one ends that catches no exception.
 *
 * WebAssembly unwinds the stack in one pass: an exception that no function catches would leave
 * the module as an error of the host's, without a call of `std::terminate`, so `start` catches it
 * and makes that call. The WASI SDK's libc++abi is built to end silently: the handler here says
 * what the usual one does (libcxxabi's cxa_default_handlers.cpp). An exception that leaves a
 * `noexcept` function is lost to it, as clang calls `std::terminate` there without one.
 */
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cxxabi.h>
#include <exception>
#include <typeinfo>

namespace {

[[noreturn]] void ended() {
  if (const std::type_info *type = abi::__cxa_current_exception_type()) {
    int status = 0;
    char *demangled = abi::__cxa_demangle(type->name(), nullptr, nullptr, &status);
    const char *name = status == 0 ? demangled : type->name();
    // The library's inner namespace, which no program writes: `std::__2::system_error`.
    if (status == 0)
      while (char *inner = std::strstr(demangled, "std::__2::"))
        std::memmove(inner + 5, inner + 10, std::strlen(inner + 10) + 1);
    try {
      throw;
    } catch (const std::exception &error) {
      std::fprintf(stderr, "terminating due to uncaught exception of type %s: %s\n", name,
                   error.what());
    } catch (...) {
      std::fprintf(stderr, "terminating due to uncaught exception of type %s\n", name);
    }
  } else
    std::fputs("terminating: an exception left a `noexcept` function, or `std::terminate` was called\n",
               stderr);
  std::abort();
}

} // namespace

extern "C" void _start();

extern "C" __attribute__((export_name("start"))) void __playground_start() {
  std::set_terminate(ended);
  try {
    _start();
  } catch (...) {
    std::terminate();
  }
}
