// A red, a green and a blue lamp on a dark wall. Where all three shine
// it is white: a screen makes its colours so. Dim one: 0.5 for a 1.0.
const vec3 STRENGTH = vec3(1.0, 1.0, 1.0);  // red, green, blue

float lamp(vec2 p, float turn) {
  vec2 middle = 0.17 * vec2(sin(turn), cos(turn));
  return smoothstep(0.28, 0.24, length(p - middle));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
  float turn = 0.3 * iTime;
  float red = lamp(p, turn);
  float green = lamp(p, turn + radians(120.0));
  float blue = lamp(p, turn + radians(240.0));
  fragColor = vec4(0.05 + STRENGTH * vec3(red, green, blue), 1.0);
}
