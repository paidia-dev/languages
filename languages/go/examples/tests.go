// The last digit of a barcode checks the twelve before it.
// Your code: Check runs the exercise's tests on it.
package main

import "fmt"

// CheckDigit adds the digits, each second one three times. The check
// digit fills the sum up to the next ten.
func CheckDigit(code string) int {
	sum := 0
	for i, c := range code {
		digit := int(c - '0')
		if i%2 == 1 {
			digit *= 3
		}
		sum += digit
	}
	return (10 - sum%10) % 10
}

func main() {
	code := "978030640615" // a book
	fmt.Printf("%s-%d\n", code, CheckDigit(code))
}
