set.seed(1)
draws <- rnorm(500, mean = 10, sd = 2)
summary(draws)

# Each page of plots is an output of its own.
hist(draws, breaks = 20, freq = FALSE, col = "grey90", border = "white",
     main = "500 draws from a normal distribution", xlab = NULL)
curve(dnorm(x, 10, 2), add = TRUE, lwd = 2, col = "firebrick")

par(mfrow = c(1, 2))
boxplot(count ~ spray, data = InsectSprays, col = "lightblue", main = "Insects by spray")
curve(dnorm, -3, 3, ylab = "Density",
      main = expression(f(x) == frac(1, sqrt(2 * pi)) * e^{-x^2 / 2}))
