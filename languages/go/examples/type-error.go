// Go does not let an error pass that nobody looks at, nor an import
// that nobody uses.
package main

import (
	"fmt"
	"os"
	"strconv"
)

func main() {
	metres := strconv.Atoi("10935")
	fmt.Println("The sea is", metres, "m deep at its deepest.")
}
