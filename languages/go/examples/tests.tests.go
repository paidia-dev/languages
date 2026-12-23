package main

import "testing"

func TestTotal(t *testing.T) {
	tests := []struct {
		name    string
		numbers []int
		want    int
	}{
		{"several", []int{1, 2, 3}, 6},
		{"negative", []int{5, -5}, 0},
		{"none", nil, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := Total(tt.numbers); got != tt.want {
				t.Errorf("Total(%v) = %d, want %d", tt.numbers, got, tt.want)
			}
		})
	}
}

func TestOrder(t *testing.T) {
	if Total([]int{3, 1, 2}) != Total([]int{1, 2, 3}) {
		t.Error("the order of the numbers changes their sum")
	}
}
