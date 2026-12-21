package main

import "fmt"

func main() {
	answers := make(chan int)
	fmt.Println("Nobody will ever send an answer.")
	fmt.Println(<-answers)
}
