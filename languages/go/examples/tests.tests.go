package main

import "testing"

func TestCheckDigit(t *testing.T) {
	tests := []struct {
		name string
		code string
		want int
	}{
		{"a book", "978030640615", 7},
		{"a sum that ends in 0", "978316148410", 0},
		{"no digits", "", 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := CheckDigit(tt.code); got != tt.want {
				t.Errorf("CheckDigit(%q) = %d, want %d", tt.code, got, tt.want)
			}
		})
	}
}

func TestSwap(t *testing.T) {
	if CheckDigit("978030640615") == CheckDigit("970830640615") {
		t.Error("nobody notices that 8 and 0 changed places")
	}
}
