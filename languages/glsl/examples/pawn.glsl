// A chess pawn by a lamp, made of four shapes.
// `scene` tells how far a point is from the nearest thing. So a ray
// of sight may walk that far, and again, until it touches something.
float scene(vec3 p) {
  float r = length(p.xz);
  float head = length(p - vec3(0.0, 1.5, 0.0)) - 0.34;
  float neck = length(vec2(max(r - 0.24, 0.0), p.y - 1.14)) - 0.05;
  float waist = 0.16 + 0.32 * exp(-3.2 * p.y);
  float body = max(r - waist, abs(p.y - 0.55) - 0.6) * 0.7;
  float foot = length(vec2(max(r - 0.44, 0.0), p.y - 0.1)) - 0.1;
  float pawn = min(min(head, neck), min(body, foot));
  return min(pawn, p.y);  // the board is at height 0
}

float walk(vec3 from, vec3 way, float most) {
  float far = 0.02;
  for (int i = 0; i < 90 && far < most; i++) {
    float next = scene(from + way * far);
    if (next < 0.001) break;
    far += next;
  }
  return far;
}

vec3 slope(vec3 p) {  // which way a surface looks
  vec2 e = vec2(0.001, 0.0);
  return normalize(vec3(scene(p + e.xyy) - scene(p - e.xyy),
                        scene(p + e.yxy) - scene(p - e.yxy),
                        scene(p + e.yyx) - scene(p - e.yyx)));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
  float a = 0.5 + 0.2 * iTime;
  vec3 eye = vec3(3.6 * sin(a), 1.9, 3.6 * cos(a));
  vec3 ahead = normalize(vec3(0.0, 0.75, 0.0) - eye);
  vec3 right = normalize(cross(ahead, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, ahead);
  vec3 way = normalize(1.5 * ahead + p.x * right + p.y * up);

  const vec3 NIGHT = vec3(0.05, 0.04, 0.05);
  vec3 color = NIGHT;
  float far = walk(eye, way, 14.0);
  if (far < 14.0) {
    vec3 at = eye + way * far;
    vec3 normal = slope(at);
    vec3 lamp = vec3(2.2, 3.4, 1.0) - at;
    vec3 light = normalize(lamp);
    vec3 wood = vec3(0.93, 0.78, 0.55);
    if (at.y < 0.005) {  // the board
      bool dark = mod(floor(at.x + 0.5) + floor(at.z + 0.5), 2.0) < 0.5;
      wood = dark ? vec3(0.32, 0.15, 0.07) : vec3(0.85, 0.65, 0.4);
    }
    float lit = max(dot(normal, light), 0.0);
    float gleam = pow(max(dot(reflect(way, normal), light), 0.0), 40.0);
    float free = walk(at + 0.01 * normal, light, length(lamp));
    if (free < length(lamp)) lit = gleam = 0.0;  // in the shadow
    color = wood * (0.12 + 13.0 * lit / dot(lamp, lamp)) + 0.35 * gleam;
    color = mix(color, NIGHT, smoothstep(4.0, 11.0, far));
  }
  fragColor = vec4(pow(color, vec3(0.8)), 1.0);
}
