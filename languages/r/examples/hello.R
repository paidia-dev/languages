# A value at the top of the program prints itself.
scores <- c(Ada = 91, Alan = 78, Grace = 85)
scores
mean(scores)
scores[scores > 80]

# Text is glued with paste(), and printed as it is with cat().
cat("Best:", names(which.max(scores)), "\n")
