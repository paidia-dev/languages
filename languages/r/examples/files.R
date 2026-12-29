# Do beans grow taller in the sun? beans.csv is a file beside the code,
# with the height in cm of 20 plants after three weeks.
beans <- read.csv("beans.csv")
aggregate(height ~ place, data = beans, FUN = mean)

# How often would chance alone make so large a difference?
test <- t.test(height ~ place, data = beans)
cat("By chance: once in", round(1 / test$p.value), "experiments\n")

par(mar = c(3, 4, 3, 1), las = 1, bg = "ivory")
boxplot(height ~ place, data = beans, col = c("grey70", "gold"),
        xlab = "", ylab = "Height (cm)", main = "Beans after three weeks")
