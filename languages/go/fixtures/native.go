// Package native calls C, which a page has none of: the build must stop.
package native

// int twice(int n) { return 2 * n; }
import "C"

func Twice(n int) int { return int(C.twice(C.int(n))) }
