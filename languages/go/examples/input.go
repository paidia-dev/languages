// How far away is the storm? Count the seconds from each flash to its
// thunder. With no input given, the program asks as it reads.
package main

import "fmt"

const speedOfSound = 0.343 // kilometres a second

func main() {
	fmt.Println("Seconds until the thunder?")
	last := 0.0
	for {
		var seconds float64
		if _, err := fmt.Scanln(&seconds); err != nil {
			break // no number any more
		}
		distance := seconds * speedOfSound
		fmt.Printf("%.1f km away", distance)
		switch {
		case last == 0:
		case distance < last:
			fmt.Print(", and nearer")
		case distance > last:
			fmt.Print(", and farther")
		}
		fmt.Println()
		last = distance
	}
}
