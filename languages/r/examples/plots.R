# The Earth breathes: carbon dioxide in the air on Mauna Loa, Hawaii.
# The data comes with R, month by month from 1959 to 1997.
par(mar = c(3, 4, 3, 1), las = 1, bg = "ivory")
plot(co2, col = "tomato", lwd = 1.5, bty = "n", xlab = "",
     ylab = "Parts in a million", main = "Each year more")

# Without the rise, the year itself is left. In summer the forests of
# the north take carbon dioxide in, and in winter they give it back.
year <- decompose(co2)$figure
round(range(year), 1)

# Each page of plots is an output of its own.
barplot(year, names.arg = substr(month.name, 1, 1), border = NA,
        col = ifelse(year > 0, "peru", "seagreen"), ylab = "",
        main = "One breath a year")
