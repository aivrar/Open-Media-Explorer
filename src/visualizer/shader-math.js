// Shared by the scene materials and post-processing passes.
export const LINEAR_COLOUR_GLSL = `
const vec3 w = vec3(0.2126, 0.7152, 0.0722);
vec3 srgbToLinear(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    vec3 linear = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
    return linear;
}
vec3 fitChroma(vec3 t, float y) {
    float s = 1.0;
    for (int i = 0; i < 3; i++) {
        float ti = i == 0 ? t.x : (i == 1 ? t.y : t.z);
        if (ti > 1e-6) s = min(s, (1.0 - y) / ti);
        else if (ti < -1e-6) s = min(s, y / -ti);
    }
    vec3 linear = clamp(vec3(y) + t * max(s, 0.0), 0.0, 1.0);
    return linear;
}
vec3 rotateChroma(vec3 linear, float angle) {
    float y = dot(linear, w);
    vec3 d = linear - vec3(y);
    vec3 n = normalize(w);
    vec3 t = d * cos(angle) + cross(n, d) * sin(angle);
    return fitChroma(t, y);
}
vec3 linearToSrgb(vec3 linear) {
    linear = clamp(linear, 0.0, 1.0);
    return mix(12.92 * linear, 1.055 * pow(linear, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), linear));
}
`;

export const SAFE_ATAN_GLSL = `
float safeAtan(vec2 p) {
    return dot(p, p) > 1e-12 ? atan(p.y, p.x) : 0.0;
}
`;
