# `?` passes over what fails; without it, the first error ends the run.
[10, "ten", 30]
| [.[] | (. / 10)?], (.[] | . / 10)
