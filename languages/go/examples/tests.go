// Your code: Check runs the exercise's tests on it.
package main

import "fmt"

// Total adds the numbers.
func Total(numbers []int) int {
	sum := 0
	for _, n := range numbers {
		sum += n
	}
	return sum
}

func main() {
	fmt.Println(Total([]int{1, 2, 3}))
}
