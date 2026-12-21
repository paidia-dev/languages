# A name that nothing defines is marked at its place, before the filter runs.
[1, 2, 3]
| map(. * 2)
| summ
