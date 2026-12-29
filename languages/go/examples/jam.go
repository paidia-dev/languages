// One car brakes once (red), and a jam rolls back. Try 8 cars.
package main

import (
	"cmp"
	"fmt"
	"sync"
)

const cars, road, moments = 11, 34, 18

func main() {
	var picture [moments][road]string
	var mirrors [cars]chan int
	for car := range mirrors {
		mirrors[car] = make(chan int, 1)
	}
	var trip sync.WaitGroup
	for car := range cars { // Each car is a goroutine of its own.
		trip.Go(func() {
			place, speed := car*road/cars, 2
			for now := range moments {
				picture[now][place] = "█"
				if speed == 0 {
					picture[now][place] = "\033[31m█\033[m"
				}
				mirrors[car] <- place // The driver behind sees this.
				ahead := <-mirrors[(car+1)%cars]
				gap := (ahead-place+road)%road - 1
				speed = min(speed+1, gap, 3)
				if car == 5 && now == 1 {
					speed = 0
				}
				place = (place + speed) % road
			}
		})
	}
	trip.Wait()
	for _, row := range picture {
		for _, spot := range row {
			fmt.Print(cmp.Or(spot, "·"))
		}
		fmt.Println()
	}
}
