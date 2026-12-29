// Two polite robots at a door: each waits until the other has gone.
package main

import "fmt"

func main() {
	left, right := make(chan bool), make(chan bool)
	go func() {
		fmt.Println("Left robot: After you!")
		<-right
		left <- true
	}()
	fmt.Println("Right robot: After you!")
	<-left
	right <- true
}
