import Std.Data.HashMap

open Std

/-- The letters of a word in order: anagrams have the same. -/
def letters (word : String) : String :=
  String.ofList (word.toList.mergeSort (· ≤ ·))

/-- Words with the same letters, together. -/
def anagrams (words : List String) : List (List String) :=
  let groups : HashMap String (List String) :=
    words.foldl (init := {}) fun groups word =>
      groups.alter (letters word) fun others =>
        some (others.getD [] ++ [word])
  (groups.values.filter (·.length > 1)).mergeSort
    fun a b => a.head! ≤ b.head!

#eval anagrams ["listen", "night", "stone", "silent", "thing",
  "lemon", "enlist", "notes", "melon", "tinsel", "onset", "tree"]
