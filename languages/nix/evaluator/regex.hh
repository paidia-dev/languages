// The C++ library's <regex>, from GNU's library on top of LLVM's. The two disagree on expressions
// that readers write: LLVM's refuses `(a|)b', and gives other groups where more than one split of
// the text is right. Nix on Linux uses GNU's, so `builtins.match' and `builtins.split' use it here.
//
// GNU's own headers (bits/regex*.h, from the compiler's package, GPL-3.0-or-later WITH
// GCC-exception-3.1) are compiled as they are, in the namespace `gnu'; this file supplies the few
// parts of the rest of their library that they name.
#pragma once
#include <algorithm>
#include <bitset>
#include <climits>
#include <compare>
#include <cstring>
#include <functional>
#include <iterator>
#include <locale>
#include <map>
#include <memory>
#include <ostream>
#include <sstream>
#include <stack>
#include <stdexcept>
#include <string>
#include <typeinfo>
#include <vector>

#include "nix/expr/deeper.hh"

namespace __gnu_cxx {
template<typename T>
struct __aligned_membuf
{
    alignas(T) unsigned char storage[sizeof(T)];
    void * _M_addr() { return storage; }
    const void * _M_addr() const { return storage; }
    T * _M_ptr() { return static_cast<T *>(_M_addr()); }
    const T * _M_ptr() const { return static_cast<const T *>(_M_addr()); }
};
template<typename Pointer, typename Container>
class __normal_iterator;
template<typename T>
struct __int_traits
{
    static constexpr T __min = std::numeric_limits<T>::min();
    static constexpr T __max = std::numeric_limits<T>::max();
};
}

namespace gnu {
using namespace std;
using std::swap;
template<bool c, typename A, typename B>
using __conditional_t = std::conditional_t<c, A, B>;
template<bool c, typename T = void>
using __enable_if_t = std::enable_if_t<c, T>;
template<typename T>
using __is_nothrow_swappable = std::is_nothrow_swappable<T>;
template<typename Iterator>
using __is_any_random_access_iter =
    std::is_base_of<std::random_access_iterator_tag, typename std::iterator_traits<Iterator>::iterator_category>;
template<typename T>
constexpr T * __addressof(T & x)
{
    return std::addressof(x);
}
template<typename A, typename B, typename Equal>
bool __equal4(A a, A aEnd, B b, B bEnd, Equal equal)
{
    return std::equal(a, aEnd, b, bEnd, equal);
}
template<typename A, typename B>
bool __equal4(A a, A aEnd, B b, B bEnd)
{
    return std::equal(a, aEnd, b, bEnd);
}
namespace __detail {
template<typename Traits>
constexpr auto __char_traits_cmp_cat(int order) noexcept
{
    return static_cast<typename Traits::comparison_category>(order <=> 0);
}
}
}

#define _GLIBCXX_VISIBILITY(v)
#define _GLIBCXX_BEGIN_NAMESPACE_VERSION
#define _GLIBCXX_END_NAMESPACE_VERSION
#define _GLIBCXX_BEGIN_NAMESPACE_CXX11
#define _GLIBCXX_END_NAMESPACE_CXX11
#define _GLIBCXX_STD_A std
#define _GLIBCXX_STD_C std
#define _GLIBCXX14_CONSTEXPR constexpr
#define _GLIBCXX17_INLINE inline
#define _GLIBCXX_DOXYGEN_ONLY(...)
#define _GLIBCXX_NODISCARD [[nodiscard]]
#define __try try
#define __catch(e) catch (e)
#define _GLIBCXX_THROW_OR_ABORT(e) throw e
#define _GLIBCXX_DEBUG_ASSERT(c)
#define _GLIBCXX_DEBUG_ONLY(c)
#define __glibcxx_assert(c)
#define __glibcxx_requires_valid_range(a, b)
#define __glibcxx_requires_string_len(s, n)

#define std gnu
#include <bits/regex_constants.h>
#include <bits/regex_error.h>
#include <bits/regex_automaton.h>
#include <bits/regex_scanner.h>
#include <bits/regex_compiler.h>
#include <bits/regex.h>
#include <bits/regex_executor.h>
#undef std

namespace gnu {
inline regex_error::regex_error(regex_constants::error_type code)
    : std::runtime_error("regex_error")
    , _M_code(code)
{
}
inline regex_error::~regex_error() throw() = default;
inline void __throw_regex_error(regex_constants::error_type code)
{
    throw regex_error(code);
}
}

namespace std {
namespace regex_constants = gnu::regex_constants;
using gnu::cmatch;
using gnu::cregex_iterator;
using gnu::csub_match;
using gnu::match_results;
using gnu::regex;
using gnu::regex_error;
using gnu::regex_iterator;
using gnu::regex_match;
using gnu::regex_replace;
using gnu::regex_search;
using gnu::regex_token_iterator;
using gnu::smatch;
using gnu::sregex_iterator;
using gnu::sregex_token_iterator;
using gnu::ssub_match;
using gnu::sub_match;
}
