# scores.csv is a file beside the code: the program finds it by its name.
scores <- read.csv("scores.csv")
scores

# The mean of each group, and who has the most points.
aggregate(points ~ group, data = scores, FUN = mean)
scores$name[which.max(scores$points)]
