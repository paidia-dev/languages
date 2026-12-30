// Soap bubbles in all colours. Their skin is as thin as a light wave,
// and light comes back from both its sides. A colour shines where the
// two waves are in step, and is gone where they cancel each other.
const vec3 WAVES = vec3(650.0, 530.0, 450.0);  // red, green, blue (nm)

float spot(vec2 p, vec2 at, float wide) {
  return smoothstep(wide, 0.0, length(p - at));
}

vec3 bubble(vec2 p) {  // its middle is 0, its rim is 1 away
  float z = sqrt(max(1.0 - dot(p, p), 0.0));
  vec2 q = 1.5 * p;
  for (float i = 1.0; i < 5.0; i++)  // the soap swirls
    q += 0.5 / i * sin(q.yx * i * 1.6 + i + iTime * vec2(0.3, 0.2));
  float skin = 330.0 - 170.0 * p.y + 60.0 * q.x;  // thin on top, in nm
  vec3 steps = 2.0 * 1.33 * skin * (0.6 + 0.4 * z) / WAVES;
  vec3 light = 0.5 - 0.5 * cos(radians(360.0) * steps);
  light *= 0.06 + 0.8 * pow(1.0 - z, 1.6);  // the rim mirrors most
  return light + spot(p, vec2(-0.5, 0.55), 0.16)
               + spot(p, vec2(0.45, -0.6), 0.12) * 0.4;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
  vec3 color = vec3(0.045, 0.06, 0.13) + vec3(0.07, 0.08, 0.14) * p.y;
  for (float i = 0.0; i < 6.0; i++) {
    float size = i == 0.0 ? 0.36 : 0.04 + 0.025 * i;
    vec2 at = i == 0.0 ? vec2(-0.1, 0.0)
                       : vec2(0.62 * cos(i * 2.6), 0.33 * sin(i * 3.7));
    at += 0.03 * sin(iTime * 0.5 + i * vec2(1.0, 2.0));
    vec2 q = (p - at) / size;
    color += bubble(q) * smoothstep(1.0, 0.98, length(q));
  }
  fragColor = vec4(color, 1.0);
}
