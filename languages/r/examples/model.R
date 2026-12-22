# mtcars comes with R: 32 cars of 1974.
cars <- transform(mtcars, tonnes = wt * 0.4536)
str(cars[c("mpg", "tonnes", "cyl")])

# The mean use of fuel for each number of cylinders.
aggregate(mpg ~ cyl, data = cars, FUN = mean)

# Heavier cars go less far on a gallon.
fit <- lm(mpg ~ tonnes, data = cars)
summary(fit)

plot(mpg ~ tonnes, data = cars, pch = 19, col = "steelblue",
     xlab = "Weight (t)", ylab = "Miles per gallon", main = "Fuel and weight")
abline(fit, lwd = 2)
