// Package lost needs a module that is not named: the build must stop.
package lost

import "rsc.io/quote"

func Hello() string { return quote.Hello() }
