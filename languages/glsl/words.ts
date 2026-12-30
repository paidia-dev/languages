/**
 * What the editor says of the language's own names: the functions of GLSL ES 3.00 that a fragment shader without
 * textures can use, its types, its words, and the uniforms of a program with `mainImage`. `T` stands for `float`, `vec2`, `vec3`
 * or `vec4`: a function takes a vector as it takes a number, each part for itself.
 */

/** A function: what it gives, its parameters, and what it does. */
export interface Built {
  gives: string;
  takes: string[];
  words: string;
}

const f = (gives: string, takes: string, words: string): Built => ({
  gives,
  takes: takes.split(", "),
  words,
});

export const FUNCTIONS: Record<string, Built> = {
  radians: f("T", "T degrees", "An angle in degrees as radians."),
  degrees: f("T", "T radians", "An angle in radians as degrees."),
  sin: f("T", "T angle", "The sine of an angle in radians: a wave between -1 and 1."),
  cos: f(
    "T",
    "T angle",
    "The cosine of an angle in radians: the sine, a quarter of a turn earlier.",
  ),
  tan: f("T", "T angle", "The tangent of an angle in radians."),
  asin: f("T", "T x", "The angle, in radians, whose sine is `x`."),
  acos: f("T", "T x", "The angle, in radians, whose cosine is `x`."),
  atan: f(
    "T",
    "T y, T x",
    "The angle, in radians, of the point (`x`, `y`), from -π to π. With one argument: the angle whose tangent it is.",
  ),
  sinh: f("T", "T x", "The hyperbolic sine."),
  cosh: f("T", "T x", "The hyperbolic cosine."),
  tanh: f("T", "T x", "The hyperbolic tangent: it goes softly from -1 to 1."),
  asinh: f("T", "T x", "The number whose hyperbolic sine is `x`."),
  acosh: f("T", "T x", "The number whose hyperbolic cosine is `x`."),
  atanh: f("T", "T x", "The number whose hyperbolic tangent is `x`."),
  pow: f("T", "T x, T y", "`x` to the power of `y`. `x` must not be negative."),
  exp: f("T", "T x", "e to the power of `x`. `exp(-x)` fades out softly."),
  log: f("T", "T x", "The natural logarithm."),
  exp2: f("T", "T x", "2 to the power of `x`."),
  log2: f("T", "T x", "The logarithm to the base 2."),
  sqrt: f("T", "T x", "The square root."),
  inversesqrt: f("T", "T x", "One divided by the square root."),
  abs: f("T", "T x", "The number without its sign. It mirrors the picture at 0."),
  sign: f("T", "T x", "-1, 0 or 1: the sign of the number."),
  floor: f("T", "T x", "The next whole number below. It numbers the cells of a grid."),
  trunc: f("T", "T x", "The number without what stands after its point."),
  round: f("T", "T x", "The nearest whole number."),
  roundEven: f("T", "T x", "The nearest whole number; a half goes to the even one."),
  ceil: f("T", "T x", "The next whole number above."),
  fract: f(
    "T",
    "T x",
    "What stands after the point: `x - floor(x)`. It repeats the picture in cells.",
  ),
  mod: f("T", "T x, T y", "The rest of `x` divided by `y`, with the sign of `y`."),
  modf: f(
    "T",
    "T x, out T whole",
    "What stands after the point; the whole number goes into `whole`.",
  ),
  min: f("T", "T x, T y", "The smaller of the two. Of two distances: both shapes together."),
  max: f("T", "T x, T y", "The larger of the two. Of two distances: what both shapes share."),
  clamp: f("T", "T x, T low, T high", "`x`, but no less than `low` and no more than `high`."),
  mix: f(
    "T",
    "T a, T b, T share",
    "From `a` to `b`: `a` where `share` is 0, `b` where it is 1, a blend between.",
  ),
  step: f("T", "T edge, T x", "0 where `x` is below `edge`, else 1: a hard edge."),
  smoothstep: f(
    "T",
    "T from, T to, T x",
    "0 below `from`, 1 above `to`, and a soft curve between: a soft edge.",
  ),
  isnan: f("bool", "T x", "Whether it is no number, as after 0.0 / 0.0."),
  isinf: f("bool", "T x", "Whether it is infinite, as after 1.0 / 0.0."),
  length: f("float", "T v", "The length of a vector: how far the point is from 0."),
  distance: f("float", "T a, T b", "How far two points are apart."),
  dot: f(
    "float",
    "T a, T b",
    "The dot product: of two directions of length 1 it is 1 where they agree, 0 at a right angle, -1 where they are opposite.",
  ),
  cross: f("vec3", "vec3 a, vec3 b", "A vector at a right angle to both."),
  normalize: f("T", "T v", "The same direction with the length 1."),
  faceforward: f("T", "T n, T ray, T from", "`n`, turned round if it points along `ray`."),
  reflect: f(
    "T",
    "T ray, T normal",
    "The direction of `ray` after a mirror with this normal, whose length is 1.",
  ),
  refract: f(
    "T",
    "T ray, T normal, float ratio",
    "The direction of `ray` inside another material, such as glass; `ratio` is that of the two refractive indices.",
  ),
  matrixCompMult: f(
    "mat",
    "mat a, mat b",
    "The product of two matrices part by part. `a * b` is the usual one.",
  ),
  outerProduct: f(
    "mat",
    "vec c, vec r",
    "The matrix whose parts are the products of a column and a row.",
  ),
  transpose: f("mat", "mat m", "The matrix with its rows as columns."),
  determinant: f(
    "float",
    "mat m",
    "The determinant: by how much the matrix makes an area or a space larger.",
  ),
  inverse: f("mat", "mat m", "The matrix that undoes this one."),
  lessThan: f("bvec", "vec a, vec b", "For each part, whether `a` is less than `b`."),
  lessThanEqual: f("bvec", "vec a, vec b", "For each part, whether `a` is at most `b`."),
  greaterThan: f("bvec", "vec a, vec b", "For each part, whether `a` is more than `b`."),
  greaterThanEqual: f("bvec", "vec a, vec b", "For each part, whether `a` is at least `b`."),
  equal: f("bvec", "vec a, vec b", "For each part, whether they are equal."),
  notEqual: f("bvec", "vec a, vec b", "For each part, whether they differ."),
  any: f("bool", "bvec b", "Whether one of the parts is true."),
  all: f("bool", "bvec b", "Whether all parts are true."),
  not: f("bvec", "bvec b", "Each part turned round."),
  dFdx: f(
    "T",
    "T x",
    "By how much the value changes from this pixel to the next one on its right.",
  ),
  dFdy: f("T", "T x", "By how much the value changes from this pixel to the next one above."),
  fwidth: f(
    "T",
    "T x",
    "By how much the value changes from pixel to pixel: the width of a sharp and smooth edge.",
  ),
  floatBitsToInt: f("int", "float x", "The 32 bits of the number, read as a whole number."),
  floatBitsToUint: f(
    "uint",
    "float x",
    "The 32 bits of the number, read as a whole number without a sign.",
  ),
  intBitsToFloat: f("float", "int x", "The 32 bits of the whole number, read as a `float`."),
  uintBitsToFloat: f("float", "uint x", "The 32 bits of the whole number, read as a `float`."),
};

/** The uniforms of a program with `mainImage`, and the names of the language that hold a value. */
export const VALUES: Record<string, { type: string; words: string }> = {
  iTime: {
    type: "uniform float",
    words: "The time in seconds. It stands still while the picture is paused.",
  },
  iTimeDelta: { type: "uniform float", words: "The seconds since the last picture." },
  iFrame: { type: "uniform int", words: "The number of the picture, from 0." },
  iResolution: {
    type: "uniform vec3",
    words: "The width and the height of the picture in pixels. The third part is 1.",
  },
  iMouse: {
    type: "uniform vec4",
    words:
      "The pointer in pixels, from the lower left corner: `xy` is where it is, `zw` where it was pressed, negative once it is let go. All are 0 until the reader clicks the picture.",
  },
  gl_FragCoord: {
    type: "in vec4",
    words:
      "The place of the pixel, from the lower left corner. The middle of the first one is (0.5, 0.5).",
  },
};

export const TYPES: Record<string, string> = {
  float: "A number with a point, such as `1.0`.",
  int: "A whole number.",
  uint: "A whole number without a sign, such as `1u`.",
  bool: "`true` or `false`.",
  vec2: "Two numbers, such as a place: `.x` `.y`.",
  vec3: "Three numbers, such as a colour, `.r` `.g` `.b`, or a point in space, `.x` `.y` `.z`.",
  vec4: "Four numbers, such as a colour with its opacity: `.r` `.g` `.b` `.a`.",
  mat2: "A matrix of two columns, such as a turn in the plane.",
  mat3: "A matrix of three columns, such as a turn in space.",
  mat4: "A matrix of four columns.",
  ivec2: "Two whole numbers.",
  ivec3: "Three whole numbers.",
  ivec4: "Four whole numbers.",
  uvec2: "Two whole numbers without a sign.",
  uvec3: "Three whole numbers without a sign.",
  uvec4: "Four whole numbers without a sign.",
  bvec2: "Two of `true` and `false`.",
  bvec3: "Three of `true` and `false`.",
  bvec4: "Four of `true` and `false`.",
  void: "Nothing: the function gives no value.",
};

export const KEYWORDS: Record<string, string> = {
  const: "The value never changes.",
  in: "The function gets a copy of the value.",
  out: "The function gives this value back.",
  inout: "The function gets the value and gives it back, changed.",
  uniform: "The same value for every pixel, given from outside.",
  precision: "How exact numbers are: `highp`, `mediump` or `lowp`.",
  discard: "Leaves this pixel as it was.",
  struct: "A type of several values with a name each.",
  for: "Repeats: `for (int i = 0; i < 8; i++) { … }`",
  while: "Repeats as long as the condition holds.",
  do: "Repeats, and asks for the condition at the end.",
  if: "Does what follows only where the condition holds.",
  else: "What to do where the condition does not hold.",
  switch: "Goes to the `case` with this whole number.",
  case: "One of the values of a `switch`.",
  default: "Every other value of a `switch`.",
  break: "Leaves the loop.",
  continue: "Goes on with the next round of the loop.",
  return: "Ends the function, with this value.",
};
