# Named groups of a regular expression become an object.
"2026-12-21 warn: disk 91% full
2026-12-22 info: backup done
2026-12-22 warn: disk 95% full"
| [splits("\n") | capture("^(?<day>\\S+) (?<level>\\w+): (?<text>.+)$")]
| group_by(.level)[]
| "\(length) \(.[0].level): \(map(.day[-2:]) | join(", "))"
