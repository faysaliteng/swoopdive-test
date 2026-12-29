#include "Motion.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

static double clamp01(double x) { return fmax(0., fmin(1., x)); }

int glint_recent(double captured, double now, double after, double max_age) {
    return isfinite(captured) && isfinite(now) && isfinite(after) && isfinite(max_age)
        && after >= 0 && captured > after && now >= captured && now - captured <= max_age;
}

// During startup or a shift of the background, there may be no reliable
// local history. Compare the current tile mean with its neighbors instead.
static int contrast(const int *mean, int i) {
    int sum = 0, count = 0;
    for (int dy = -1; dy <= 1; dy++) {
        for (int dx = -1; dx <= 1; dx++) {
            int x = i % 10 + dx, y = i / 10 + dy;
            if ((dx || dy) && x >= 0 && x < 10 && y >= 0 && y < 10) {
                sum += abs(mean[i] - mean[10 * y + x]);
                count++;
            }
        }
    }
    return sum / (16 * count);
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
    if (restart) {
        memset(h->age, 0, sizeof h->age);
        h->has_position = 0;
        return out;
    }
    int weights[100] = {0}, seen[100] = {0};
    // A tile contains 4x4 samples. Preserve the location of current foreground
    // samples instead of attributing every changed edge to its tile center.
    int px[100] = {0}, py[100] = {0}, support[100] = {0}, active[100] = {0};
    const int exposure = sum / 1600;
    for (int i = 0; i < 100; i++) {
        int energy = 0, unknown = 0, entering = 0;
        for (int k = 0; k < 16; k++) {
            const int d = abs(delta[i][k] - exposure);
            energy += d;
            const int v = h->last[i][k];
            // Four quiet deltas establish a baseline. Hold it through a
            // passing object, then relearn if the change persists.
            const int age = h->age[i][k];
            const int base = (int)h->background[i][k] + exposure;
            const int mismatch = abs(v - base) > 20;
            if (age >= 4 && mismatch) {
                px[i] += 2 * (k % 4) + 1;
                py[i] += 2 * (k / 4) + 1;
                support[i]++;
                entering += d > 20;
                h->background[i][k] = (uint8_t)(base < 0 ? 0 : base > 255 ? 255 : base);
                h->age[i][k] = age < 24 ? age + 1 : 0;
            } else {
                if (d > 20 && age < 4) unknown++;
                h->background[i][k] = (uint8_t)v;
                h->age[i][k] = age >= 4 ? 4 : d <= 20 ? age + 1 : 0;
            }
        }
        active[i] = energy > 16 * 16 || (entering && support[i] >= 2);
        if (active[i]) out.changed++;
        if (support[i]) {
            weights[i] = support[i];
        } else if (active[i] && unknown) {
            const int edge = contrast(mean, i);
            if (edge >= 8) weights[i] = energy * edge;
        }
    }
    // Camera pans and scene cuts aren't reliable individual target motion.
    if (out.changed == 0 || out.changed > 52) {
        if (out.changed > 52) memset(h->age, 0, sizeof h->age);
        h->has_position = 0;
        return out;
    }
    // A shifted background must not be used as evidence for a foreground.
    // In a widespread but partial change, keep only a compact moving patch
    // beyond the middle 90% of the current luminance distribution.
    const int unstable = out.changed > 16;
    if (unstable) {
        memset(h->age, 0, sizeof h->age);
        int hist[16] = {0}, lo = 0, hi = 15, lower = 0, upper = 0;
        for (int i = 0; i < 100; i++)
            for (int k = 0; k < 16; k++) hist[h->last[i][k] >> 4]++;
        while (lo < 15 && (lower += hist[lo]) < 80) lo++;
        while (hi > 0 && (upper += hist[hi]) < 80) hi--;
        for (int i = 0; i < 100; i++) {
            px[i] = py[i] = support[i] = active[i] = 0;
            for (int k = 0; k < 16; k++) {
                const int v = h->last[i][k];
                if (v >= 16 * lo - 24 && v <= 16 * hi + 39) continue;
                px[i] += 2 * (k % 4) + 1;
                py[i] += 2 * (k / 4) + 1;
                support[i]++;
                active[i] |= abs(delta[i][k] - exposure) > 24;
            }
            weights[i] = support[i];
        }
    }
    double best = 0;
    int refined = 0;
    for (int i = 0; i < 100; i++) {
        if (!weights[i] || seen[i]) continue;
        const int reliable = support[i] > 0;
        int q[100], n = 1, mass = 0, moving = 0, visible = !reliable;
        double sx = 0, sy = 0;
        q[0] = i;
        seen[i] = 1;
        for (int j = 0; j < n; j++) {
            const int a = q[j], weight = weights[a];
            mass += weight;
            moving |= active[a];
            // If history first learned a stationary target, its departure
            // can look like new foreground. Never point at a blank patch.
            if (!visible && contrast(mean, a) >= 4) visible = 1;
            sx += weight * (a % 10) + (reliable ? px[a] / 8. : weight * .5);
            sy += weight * (a / 10) + (reliable ? py[a] / 8. : weight * .5);
            const int neighbors[] = {a - 10, a + 10, a % 10 ? a - 1 : -1, a % 10 != 9 ? a + 1 : -1};
            for (int z = 0; z < 4; z++) {
                int b = neighbors[z];
                if (b < 0 || b >= 100 || seen[b] || !weights[b] || (support[b] > 0) != reliable) continue;
                seen[b] = 1;
                q[n++] = b;
            }
        }
        if (!moving || !visible || (reliable && mass < (unstable ? 4 : 2))) continue;
        const double x = sx / (10 * mass), y = sy / (10 * mass);
        double score = mass;
        if (h->has_position) score /= 1 + 5 * hypot(x-h->x-h->vx*dt, y-h->y-h->vy*dt);
        if (reliable > refined || (reliable == refined && score > best)) {
            refined = reliable;
            best = score;
            out.x = x;
            out.y = y;
        }
    }
    if (best == 0) { h->has_position = 0; return out; }
    if (h->has_position && dt < .25 && dt >= .01 && hypot(out.x - h->x, out.y - h->y) < .32) {
        const double vx = (out.x - h->x) / dt, vy = (out.y - h->y) / dt;
        // Adapt quickly on a decisive reversal. Smooth quantization jitter
        // more at high sampling rates, where a one-cell jump looks faster.
        const int turn = h->vx * vx + h->vy * vy < 0 && hypot(vx, vy) > .6;
        const double gain = !refined ? .65 : turn ? .9 : fmax(.4, fmin(.80, 16 * dt));
        h->vx += gain * (vx - h->vx);
        h->vy += gain * (vy - h->vy);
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
