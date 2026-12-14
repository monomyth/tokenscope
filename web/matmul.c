// Scalar GGUF decoding and SIMD tiled dot products. This module has no
// system calls or imports. Input offsets are checked by the pinned loader.
#include <wasm_simd128.h>
typedef unsigned char u8;
static float halves[65536];
static float weight[8192] __attribute__((aligned(16)));
void initialize(void) {
    for (int i = 0; i < 65536; i++) {
        union {
            float f;
            unsigned u;
        } val;
        unsigned exponent = (i >> 10) & 31;
        val.u = exponent ? ((exponent + 112) << 23) | ((i & 1023) << 13) : 0;
        if (!exponent)
            val.f = (float)(i & 1023) / 16777216.0f;
        halves[i] = (i & 32768) ? -val.f : val.f;
    }
}
static inline float h(const u8 *p) { return halves[p[0] + 256 * p[1]]; }
static inline void q4(const u8 *w, float *r) {
    float base = h(w), min = h(w + 2);
    for (int j = 0; j < 8; j++) {
        int k = j % 4, ds = w[4 + k], ms = w[8 + k], extra = w[12 + k];
        float d = base * (j < 4 ? ds & 63 : (extra & 15) + ((ds >> 6) << 4));
        float m = min * (j < 4 ? ms & 63 : (extra >> 4) + ((ms >> 6) << 4));
        const u8 *code = w + 16 + (j >> 1) * 32;
        for (int l = 0; l < 32; l++)
            r[j * 32 + l] = d * ((code[l] >> (j % 2 * 4)) & 15) - m;
    }
}
static inline void q6(const u8 *w, float *r) {
    float base = h(w + 208);
    for (int j = 0; j < 16; j++) {
        const u8 *lo = w + (j / 8) * 64 + (j % 4) * 16;
        const u8 *hi = w + 128 + (j / 8) * 32 + (j % 2) * 16;
        float d = base * (signed char)w[192 + j];
        for (int l = 0; l < 16; l++) {
            int code = ((lo[l] >> (j % 8 >= 4 ? 4 : 0)) & 15) | (((hi[l] >> ((j / 2 % 4) * 2)) & 3) << 4);
            r[j * 16 + l] = d * (code - 32);
        }
    }
}
static inline float dot(const float *x, int width) {
    v128_t a = wasm_f32x4_splat(0), b = a, c = a, d = a;
    for (int j = 0; j < width; j += 16) {
#define MAC(acc, offset)                                                                                 \
    acc = wasm_f32x4_add(                                                                                \
        acc, wasm_f32x4_mul(wasm_v128_load(weight + j + offset), wasm_v128_load(x + j + offset)))
        MAC(a, 0);
        MAC(b, 4);
        MAC(c, 8);
        MAC(d, 12);
#undef MAC
    }
    a = wasm_f32x4_add(wasm_f32x4_add(a, b), wasm_f32x4_add(c, d));
    return wasm_f32x4_extract_lane(a, 0) + wasm_f32x4_extract_lane(a, 1) + wasm_f32x4_extract_lane(a, 2) +
           wasm_f32x4_extract_lane(a, 3);
}
void project(const u8 *weights, int type, const float *x, float *out, int width, int rows, int batch) {
    for (int row = 0; row < rows; row++) {
        if (type == 12) {
            for (int j = 0; j < width; j += 256, weights += 144)
                q4(weights, weight + j);
        } else {
            for (int j = 0; j < width; j += 256, weights += 210)
                q6(weights, weight + j);
        }
        for (int b = 0; b < batch; b++)
            out[b * rows + row] = dot(x + b * width, width);
    }
}
