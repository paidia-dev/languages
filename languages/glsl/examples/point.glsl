// The mistake that everybody makes first: 1 is not 1.0.
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  float red = 1;
  fragColor = vec4(red, 0.0, 0.0, 1.0);
}
