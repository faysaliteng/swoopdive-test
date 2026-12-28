#include "Motion.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

static double clamp01(double x) { return fmax(0., fmin(1., x)); }

int glint_recent(double captured, double now, double after, double max_age) {
    return isfinite(captured) && isfinite(now) && isfinite(after) && isfinite(max_age)
        && after >= 0 && captured > after && now >= captured && now - captured <= max_age;
}

// 16 sub-samples per tile, one common exposure adjustment and one 4-connected flood fill.
// Retain the strongest compact motion region. No pixels leave the device here.
GlintMotion glint_step(GlintTrack *h, const uint8_t *p, size_t w, size_t rows, size_t stride, double t) {
    GlintMotion out = {0};
    if (!h || !p || w < 40 || rows < 40 || stride < w || rows > SIZE_MAX / stride ||
        w > 65536 || rows > 65536 || !isfinite(t) || t <= 0 || t <= h->stamp) return out;
    const double dt = t - h->stamp;
    const int restart = !h->stamp || dt > 0.55 || h->width != w || h->height != rows;
    h->width = w;
    h->height = rows;
    h->stamp = t;
    out.fresh = 1;
    int delta[100][16], sum = 0, mean[100] = {0};
    for (int i = 0; i < 100; i++) {
        for (int k = 0; k < 16; k++) {
            size_t x = (8 * (i % 10) + 2 * (k % 4) + 1) * w / 80;
            size_t y = (8 * (i / 10) + 2 * (k / 4) + 1) * rows / 80;
            uint8_t v = p[y * stride + x];
            delta[i][k] = (int)v - h->last[i][k];
            sum += delta[i][k];
            mean[i] += v;
            h->last[i][k] = v;
        }
    }
    if (restart) { h->has_position = 0; return out; }
    int weights[100] = {0}, seen[100] = {0};
    const int exposure = sum / 1600;
    for (int i = 0; i < 100; i++) {
        int energy = 0;
        for (int k = 0; k < 16; k++) energy += abs(delta[i][k] - exposure);
        if (energy > 16 * 16) {
            // A bright or dark moving tile leaves a strong trailing difference too.
            // Prefer current spatial contrast to resolve a one-frame reversal.
            int contrast = 0, count = 0;
            for (int dy = -1; dy <= 1; dy++) {
                for (int dx = -1; dx <= 1; dx++) {
                    int x = i % 10 + dx, y = i / 10 + dy;
                    if ((dx || dy) && x >= 0 && x < 10 && y >= 0 && y < 10) {
                        contrast += abs(mean[i] - mean[10 * y + x]);
                        count++;
                    }
                }
            }
            // The old position also changes as a target leaves. If the new
            // tile blends into its neighbors, count the change but do not
            // treat that empty region as evidence for the next position.
            const int edge = contrast / (16 * count);
            if (edge >= 8) weights[i] = energy * edge;
            out.changed++;
        }
    }
    // Camera pans and scene cuts aren't reliable individual target motion.
    if (out.changed == 0 || out.changed > 52) { h->has_position = 0; return out; }
    double best = 0;
    for (int i = 0; i < 100; i++) {
        if (!weights[i] || seen[i]) continue;
        int q[100], n = 1, mass = 0;
        double sx = 0, sy = 0;
        q[0] = i;
        seen[i] = 1;
        for (int j = 0; j < n; j++) {
            const int a = q[j], weight = weights[a];
            mass += weight;
            sx += weight * ((a % 10) + .5);
            sy += weight * ((a / 10) + .5);
            const int neighbors[] = {a - 10, a + 10, a % 10 ? a - 1 : -1, a % 10 != 9 ? a + 1 : -1};
            for (int z = 0; z < 4; z++) {
                int b = neighbors[z];
                if (b < 0 || b >= 100 || seen[b] || !weights[b]) continue;
                seen[b] = 1;
                q[n++] = b;
            }
        }
        const double x = sx / (10 * mass), y = sy / (10 * mass);
        double score = mass;
        if (h->has_position) score /= 1 + 5 * hypot(x-h->x-h->vx*dt, y-h->y-h->vy*dt);
        if (score > best) { best = score; out.x = x; out.y = y; }
    }
    if (best == 0) { h->has_position = 0; return out; }
    if (h->has_position && dt < .25 && dt >= .01 && hypot(out.x - h->x, out.y - h->y) < .32) {
        h->vx = .65 * (out.x - h->x) / dt + .35 * h->vx;
        h->vy = .65 * (out.y - h->y) / dt + .35 * h->vy;
    } else {
        h->vx = h->vy = 0;
    }
    h->x = out.x;
    h->y = out.y;
    h->has_position = out.detected = 1;
    out.predicted_x = clamp01(out.x + .05 * h->vx);
    out.predicted_y = clamp01(out.y + .05 * h->vy);
    return out;
}
