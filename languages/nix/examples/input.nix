# Nix calls a file that is a function with the arguments it is given: `--argstr` gives a string, `--arg`
# an expression. Without any, the value is the function.
{
  name ? "world",
  count ? 1,
}:
builtins.genList (n: "${toString (n + 1)}: Hello, ${name}!") count
