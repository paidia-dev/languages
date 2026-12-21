package main

import (
	"fmt"
	"os"
)

func half(n int) (int, error) {
	if n%2 != 0 {
		return 0, fmt.Errorf("%d is odd", n)
	}
	return n / 2, nil
}

func main() {
	var n string = half(10)
	fmt.Println(n)
}
