# When is it dry in Rome? Give 1 °C the height of 2 mm of rain: the dry
# months are those in which the red line is above the blue one.
import matplotlib.pyplot as plt
import numpy as np

warmth = np.array([7.5, 8.0, 10.7, 13.6, 18.0, 22.5, 25.1, 25.4, 21.0, 17.0, 12.4, 8.5])
rain = np.array([66, 63, 59, 69, 57, 30, 20, 30, 65, 88, 108, 98])
need = 2 * warmth
month = np.arange(12)

figure, mm = plt.subplots(figsize=(6, 4), layout="constrained")
mm.plot(month, rain, color="tab:blue", linewidth=2.5)
mm.plot(month, need, color="tab:red", linewidth=2.5)

look = {"interpolate": True, "alpha": 0.35}
mm.fill_between(month, rain, need, where=rain > need, color="tab:blue", **look)
mm.fill_between(month, rain, need, where=rain < need, color="tab:orange", **look)
mm.text(6, 34, "dry", ha="center", fontsize=14)
mm.text(10, 55, "wet", ha="center", fontsize=14)

mm.set(title="Rome, 1991 to 2020", xlim=(0, 11), ylim=(0, 120))
mm.set_xticks(month, "JFMAMJJASOND")
mm.set_ylabel("rain in mm", color="tab:blue")

# The same heights, read as degrees.
degrees = mm.secondary_yaxis("right", functions=(lambda y: y / 2, lambda y: y * 2))
degrees.set_ylabel("warmth in °C", color="tab:red")

plt.show()
