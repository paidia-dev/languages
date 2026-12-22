#pragma once
// Evaluation deeper than an engine's stack. A worker has about 1 MB of it, which holds some hundred to a
// thousand nested calls of Nix; its own limit, `max-call-depth`, is 10000. When the stack grows short, the
// rest of the work goes on upon a new one, which JavaScript Promise Integration gives (main.cc).
#include <optional>
#include <type_traits>
#include <utility>

namespace nix {

// Whether so much of the stack is in use that the work should go on upon a new one.
bool stackIsShort();

// Calls `work(what)` upon a new stack, and comes back when it is done or throws.
void onNewStack(void (*work)(void *), void * what);

template<typename F>
[[gnu::noinline]] auto deeper(F f) -> std::invoke_result_t<F>
{
    using R = std::invoke_result_t<F>;
    if constexpr (std::is_void_v<R>)
        onNewStack([](void * f) { (*static_cast<F *>(f))(); }, &f);
    else {
        std::optional<R> result;
        auto keep = [&]() { result.emplace(f()); };
        onNewStack([](void * what) { (*static_cast<decltype(keep) *>(what))(); }, &keep);
        return std::move(*result);
    }
}

} // namespace nix

// For the start of a function that recurses: `call` is the function with its own arguments.
#define GO_DEEPER(call) \
    if (stackIsShort()) [[unlikely]] \
        return deeper([&]() { return call; });
