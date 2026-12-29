# People per square kilometre. A division of whole numbers drops the
# rest, so half of the area is added first: that rounds to the nearest.
{ people, km2, ... }: (people + km2 / 2) / km2
