// The addresses of a small network: /29 leaves 3 of the 32 bits free.
// Try /28, or your own network.
package main

import (
	"fmt"
	"iter"
	"net/netip"
)

// addresses yields one after the other, as long as the loop wants more.
func addresses(network netip.Prefix) iter.Seq[netip.Addr] {
	return func(yield func(netip.Addr) bool) {
		a := network.Masked().Addr()
		for network.Contains(a) && yield(a) {
			a = a.Next()
		}
	}
}

func main() {
	home := netip.MustParsePrefix("192.168.1.40/29")
	for a := range addresses(home) {
		fmt.Printf("%v  %08b\n", a, a.As4()[3])
	}
}
