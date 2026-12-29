# How long is the way to work? Each line of the input is a day, in
# minutes. stem() draws them: the tens on the left, then the ones.
minutes <- scan(file("stdin"), quiet = TRUE)
unit <- commandArgs(trailingOnly = TRUE)

stem(minutes, scale = 2)
cat("Half of the days it takes", median(minutes), "minutes or less.\n")
cat("To be late once in ten days, plan", quantile(minutes, 0.9), "\n")
cat("Arguments:", if (length(unit) > 0) unit else "none", "\n")
