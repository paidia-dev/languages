#!/usr/bin/env bash
# A descriptor given to a group, a function or a subshell, and the two streams swapped.
log() { echo "log $1" >&3; }
{ log group; } 3>&1; log function 3>&1; ( log subshell ) 3>&1
{ log file; { log inner; }; } 3>f; cat f
errors=$( { echo out; echo err >&2; } 3>&1 1>&2 2>&3 ); echo "[$errors]"
