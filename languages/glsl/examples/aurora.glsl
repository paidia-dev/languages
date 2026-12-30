// Northern lights over a mountain lake.
const vec3 GREEN = vec3(0.1, 0.8, 0.4);
const vec3 VIOLET = vec3(0.6, 0.1, 0.7);

float noise(float x) {
  float i = floor(x), f = smoothstep(0.0, 1.0, x - i);
  vec2 ends = fract(sin(vec2(i, i + 1.0)) * 4375.5);
  return mix(ends.x, ends.y, f);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 p = fragCoord / iResolution.y - vec2(0.0, 0.27);
  bool lake = p.y < 0.0;  // a mirror with small waves
  if (lake) {
    p.x += 0.004 * sin(p.y * 400.0 + iTime);
    p.y *= -2.0;
  }

  vec3 color = vec3(0.02, 0.09, 0.2) * (1.0 - p.y);
  vec2 cell = ceil(p * 250.0);
  float star = fract(sin(dot(cell, vec2(12.9, 78.2))) * 4e4);
  if (star > 0.998) color += 0.5;

  for (float i = 0.0; i < 4.0; i++) {  // four curtains
    float fold = 0.15 * sin(p.x * 4.0 + i * 2.0 + iTime * 0.3);
    float x = p.x + fold;
    float foot = 0.18 + 0.09 * i;
    foot += 0.1 * sin(x * 3.0 - i + iTime * 0.2);
    float up = p.y - foot;
    float ray = noise(x * 30.0 + i) * noise(x * 7.0 - iTime);
    float light = (0.3 + ray) * smoothstep(-0.02, 0.05, up);
    light *= exp(-6.0 * up);
    color += light * mix(GREEN, VIOLET, up * 2.5);
  }

  float hill = 0.13 * noise(p.x * 5.0 + 3.0);
  hill += 0.04 * noise(p.x * 22.0);
  if (p.y < hill) color = vec3(0.0, 0.03, 0.05) * (1.0 + p.y);
  fragColor = vec4(lake ? 0.6 * color : color, 1.0);
}
