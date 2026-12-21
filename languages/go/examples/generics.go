package main

import (
	"cmp"
	"fmt"
	"iter"
	"slices"
	"strings"
)

// Tree is a binary search tree of any ordered type.
type Tree[T cmp.Ordered] struct {
	left, right *Tree[T]
	value       T
}

// Insert returns the tree with v in it.
func (t *Tree[T]) Insert(v T) *Tree[T] {
	switch {
	case t == nil:
		return &Tree[T]{value: v}
	case v < t.value:
		t.left = t.left.Insert(v)
	case v > t.value:
		t.right = t.right.Insert(v)
	}
	return t
}

// All yields the values in order.
func (t *Tree[T]) All() iter.Seq[T] {
	return func(yield func(T) bool) { t.each(yield) }
}

func (t *Tree[T]) each(yield func(T) bool) bool {
	return t == nil || t.left.each(yield) && yield(t.value) && t.right.each(yield)
}

func main() {
	var words *Tree[string]
	for word := range strings.FieldsSeq("the quick brown fox jumps over the lazy dog") {
		words = words.Insert(word)
	}
	for word := range words.All() {
		if word > "p" {
			break
		}
		fmt.Println(word)
	}
	fmt.Println(slices.Collect(words.All()))
}
