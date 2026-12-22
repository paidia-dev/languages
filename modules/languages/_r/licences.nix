# The licences (SPDX expressions) of R packages for which nixpkgs names none, or not those of the parts by
# others: what modules/languages/r.nix writes in the manifest. Read from each package's DESCRIPTION, its
# notes on licences and the headers of its sources. Where a package offers GPL-2 or GPL-3, it is GPL-3 here,
# as R is.
{
  # Those that every R comes with.
  boot = "LicenseRef-Unlimited";
  class = "GPL-3.0-only";
  cluster = "GPL-3.0-only";
  codetools = "GPL-3.0-only";
  foreign = "GPL-3.0-only AND LGPL-2.1-or-later";
  KernSmooth = "LicenseRef-Unlimited AND LicenseRef-Public-Domain";
  lattice = "GPL-3.0-only";
  MASS = "GPL-3.0-only";
  Matrix = "GPL-3.0-only AND LGPL-2.1-or-later AND BSD-3-Clause AND Apache-2.0";
  mgcv = "GPL-3.0-only";
  nlme = "GPL-3.0-only";
  nnet = "GPL-3.0-only";
  rpart = "GPL-3.0-only";
  spatial = "GPL-3.0-only";
  survival = "LGPL-2.0-or-later";

  # ggplot2, dplyr and what they need.
  cli = "MIT AND Apache-2.0 AND BSD-2-Clause AND Zlib AND LicenseRef-Public-Domain";
  rlang = "MIT AND BSD-2-Clause";
  utf8 = "Apache-2.0 AND Unicode-DFS-2016";
  vctrs = "MIT AND MPL-2.0";
}
