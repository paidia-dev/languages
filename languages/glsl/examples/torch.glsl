// Deer on the wall of a cave. Click the picture, then move the pointer:
// it holds the torch.
float noise(vec2 p) {
  vec2 i = floor(p), f = smoothstep(0.0, 1.0, p - i);
  vec4 h = fract(sin(vec4(0, 1, 57, 58) + i.x + i.y * 57.0) * 43758.5);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}

float rock(vec2 p) {  // how far the wall stands out
  return noise(p * 3.0) + 0.5 * noise(p * 7.0) + 0.2 * noise(p * 19.0)
       + 0.1 * noise(p * 47.0);
}

float line(vec2 p, vec2 a, vec2 b, float wide) {
  float t = clamp(dot(p - a, b - a) / dot(b - a, b - a), 0.0, 1.0);
  return length(p - mix(a, b, t)) - wide;
}

float deer(vec2 p) {  // under 0 where there is paint
  p.y -= 0.02 * sin(p.x * 9.0);
  float d = length(p * vec2(0.55, 1.0)) - 0.07;
  d = min(d, line(p, vec2(0.09, 0.03), vec2(0.17, 0.12), 0.022));
  d = min(d, line(p, vec2(0.17, 0.12), vec2(0.215, 0.1), 0.017));
  for (float i = 0.0; i < 4.0; i++) {
    vec2 hip = vec2(-0.1 + 0.07 * i, -0.03);
    vec2 hoof = hip + vec2(0.03 * cos(i * 2.0), -0.13);
    d = min(d, line(p, hip, hoof, 0.007));
    vec2 horn = vec2(0.17 - 0.018 * i, 0.13 + 0.028 * i);
    d = min(d, line(p, horn, horn + vec2(0.05, 0.045), 0.005));
    d = min(d, line(p, horn, horn + vec2(-0.018, 0.028), 0.006));
  }
  return d;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 middle = 0.5 * iResolution.xy;
  vec2 p = (fragCoord - middle) / iResolution.y;
  vec2 torch = vec2(0.45, 0.1) * sin(iTime * vec2(0.4, 0.7));
  torch.y += 0.1;
  if (iMouse.x > 0.0) torch = (iMouse.xy - middle) / iResolution.y;

  float high = rock(p);
  vec2 e = vec2(0.004, 0.0);
  vec2 fall = high - vec2(rock(p + e), rock(p + e.yx));
  vec3 normal = normalize(vec3(fall, 0.05));
  vec3 color = vec3(0.45, 0.33, 0.22) + vec3(0.21, 0.19, 0.15) * high;

  float paint = deer(p + vec2(0.4, 0.08));
  paint = min(paint, deer(1.3 * p - vec2(0.16, 0.17)));
  paint = min(paint, deer(1.1 * p - vec2(0.55, -0.13)));
  float worn = 0.35 + 0.65 * noise(p * 40.0);
  worn *= smoothstep(0.006, -0.004, paint);
  color = mix(color, vec3(0.35, 0.08, 0.03), worn);

  vec3 way = vec3(torch - p, 0.25);
  float light = max(dot(normal, normalize(way)), 0.0) / dot(way, way);
  light *= 0.12 + 0.015 * noise(vec2(iTime * 8.0, 0.0));  // it flickers
  fragColor = vec4(color * (0.03 + light * vec3(1.3, 0.85, 0.5)), 1.0);
}
