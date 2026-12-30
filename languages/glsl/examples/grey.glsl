// A grey bar between light and dark. Is it darker on its left side?
// It is one grey. Wait until what lies around it is grey too.
const float BAR = 0.5;

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 p = fragCoord / iResolution.xy;
  float strength = 0.5 + 0.5 * cos(iTime * 0.5);
  float around = mix(0.5, 1.0 - p.x, strength);
  bool bar = abs(p.x - 0.5) < 0.42 && abs(p.y - 0.5) < 0.12;
  fragColor = vec4(vec3(bar ? BAR : around), 1.0);
}
