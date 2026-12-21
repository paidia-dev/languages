package main

import (
	"bufio"
	"fmt"
	"os"
	"strings"
)

// Standard input and the arguments are the fields below the code; with no input given, the program
// asks for each line as it reads it.
func main() {
	fmt.Print("What is your name? ")
	name, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	name = strings.TrimSpace(name)
	if name == "" {
		name = "world"
	}
	fmt.Printf("\nHello, %s!\n", name)
	fmt.Println("Arguments:", os.Args[1:])
}
