#ifndef GLINT_IOS_MOTION_H
#define GLINT_IOS_MOTION_H
#include <stdint.h>
#include <stddef.h>

// The camera delegate owns this state on one serial queue.
typedef struct {
    uint8_t last[100][16];
    // Tiny per-sample baseline. Only trust stable observations on this stream.
    uint8_t background[100][16], age[100][16];
    double stamp, x, y, vx, vy;
    size_t width, height;
    int has_position;
} GlintTrack;

typedef struct {
    int changed, detected, fresh;
    double x, y, predicted_x, predicted_y;
} GlintMotion;

// All timestamps share a monotonic clock. Only accept frames after consent.
int glint_recent(double captured, double now, double after, double max_age);

GlintMotion glint_step(GlintTrack *history, const uint8_t *y_plane,
                       size_t width, size_t height, size_t stride, double seconds);

#endif
