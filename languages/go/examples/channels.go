package main

import (
	"fmt"
	"sync"
	"time"
)

// square answers every number it receives, until there are no more.
func square(numbers <-chan int, squares chan<- int) {
	for n := range numbers {
		time.Sleep(time.Duration(n) * time.Millisecond)
		squares <- n * n
	}
}

func main() {
	numbers, squares := make(chan int), make(chan int)

	var workers sync.WaitGroup
	for range 4 {
		workers.Go(func() { square(numbers, squares) })
	}
	go func() {
		for n := range 10 {
			numbers <- n + 1
		}
		close(numbers)
		workers.Wait()
		close(squares)
	}()

	sum := 0
	for s := range squares {
		sum += s
	}
	fmt.Println("The sum of the first ten squares is", sum)

	select {
	case n := <-make(chan int):
		fmt.Println("Somebody sent", n)
	case <-time.After(50 * time.Millisecond):
		fmt.Println("Nobody sent anything for 50 ms")
	}
}
