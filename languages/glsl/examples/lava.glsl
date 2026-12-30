// A lava lamp. How do two blobs of wax flow together? Each adds to a
// sum, more the nearer it is to this pixel. Wax is where the sum passes
// 1, so between two near blobs a bridge appears.
float wax(vec2 p) {
  float sum = 0.0;
  for (float i = 0.0; i < 9.0; i++) {
    float size = 0.08 + 0.07 * fract(i * 0.38);
    float speed = 0.2 + 0.3 * fract(i * 0.62);
    vec2 blob = vec2(0.75 * sin(i * 2.4 + iTime * 0.05),
                     0.55 * sin(i * 4.1 + iTime * speed));
    sum += size * size / dot(p - blob, p - blob);
  }
  return sum;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
  float sum = wax(p), warm = 0.5 - p.y;  // the bulb is below

  vec3 oil = mix(vec3(0.1, 0.0, 0.3), vec3(0.8, 0.0, 0.4), warm * warm);
  oil += 0.2 * min(sum, 1.0) * vec3(0.8, 0.2, 0.3);
  vec3 hot = mix(vec3(0.85, 0.1, 0.3), vec3(1.0, 0.7, 0.15), warm);
  float middle = 1.0 - 1.0 / max(sum, 1.0);  // 0 at the rim of the wax
  hot *= 0.65 + 0.5 * middle;
  fragColor = vec4(mix(oil, hot, smoothstep(1.0, 1.05, sum)), 1.0);
}
