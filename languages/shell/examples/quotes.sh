#!/usr/bin/env bash
# ShellCheck sees the bug: without quotes, the name of one file is three words.
photo="my summer photo.txt"
touch "$photo"

count() { echo "$# named"; }
count $photo
count "$photo"

rm $photo
