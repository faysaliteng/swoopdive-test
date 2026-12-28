# A deadline-based choice for local screen tracking

## Question

Given one visible target and a known input delay, where should a local follower aim? When should it decline to act, and what changes should a slower semantic model hear about? This is a limited online decision problem. It does not solve arbitrary scene understanding. The implementation is an engineering experiment. No claim of priority, new physical law or quantum advantage is made.

## The control clock

For a serial path, time to visible effect is capture wait + transfer + inference + planning + input dispatch + display wait. If 100 independent remote requests must all return, completion depends on the maximum response time plus dispatch and fusion. Under the illustrative assumption of independent identically distributed latencies with CDF F, the probability that all return by time t is F(t)^100. Even at the per-call 99th percentile that gives approximately 0.366. Correlated queues invalidate independence. This calculation does not measure a provider.

The fixed 10 × 10 logical grid in src/tile-eye.js uses one local scan. Color evidence is compiled from positive and surrounding negative samples into a 32,768-entry quantized RGB lookup. Each tile contributes to a shared mask. Connected components cross tile boundaries. Per-frame scan cost is O(W H) and the working mask is O(W H). A tile grid alone cannot establish a speedup. The advantage of this implementation is a restricted target, small working image, compiled scoring and no network dependency in the decision loop. Conflicting candidates, implausible area changes and scene cuts cause abstention.

## A finite coverage rule

Let d be the expected actuation delay including measurement age. In frame-locked trials with tick interval Δ, use h = ceil(d / Δ) Δ. Five candidates extrapolate the latest position, latest velocity, blended recent and longer velocity, damped curvature, and a two-step secant velocity. Known reflective walls are used only for the controlled simulation. For a future point pᵢ issued at t with deadline t + h, wait until later observations bracket that deadline. Interpolate to the deadline when the observation gap allows. Update each discounted miss estimate Lᵢ as follows.

    Lᵢ ← 0.82 Lᵢ + 0.18 min(6, ||pᵢ − observed(t+h)|| / r)
    wᵢ = bᵢ exp(−2.2 Lᵢ)
    A(z) = Σᵢ wᵢ 1[||pᵢ − z|| ≤ 0.8 r] / Σᵢ wᵢ

Here r scales with observed target size. The positive factors bᵢ change when velocity changes sharply. The constants are development choices. Weight agreement is a decision heuristic, not a calibrated posterior probability.

**Finite candidate proposition.** For positive weights and equal closed disks in the plane, some maximizer of A is a disk center or a pairwise boundary intersection. Take the disks covering a maximum-weight point. Their nonempty intersection is compact and convex. If they have the same center, the center suffices. Otherwise a singleton intersection requires at least two active boundaries. A positive-area intersection either has boundary arcs meeting at a vertex or consists of a single disk contained in all the others. The latter is possible for equal radii only for coincident disks. A vertex is a boundary intersection and preserves all the original covered weights. This proves the proposition. Numerical tolerances and screen bounds still matter in software.

The implementation tests those candidates plus midpoints and a mean. It prefers lower clipped error on ties. It can move to the covered weighted centroid if coverage is preserved. Complexity is O(K³) for K hypotheses, with K fixed at five. This is deliberately separate from the number of tiles. The controller withholds action on low tracking confidence, missing evidence, offscreen solutions or covered mass below 0.56. It does not guarantee a globally optimal trajectory. Two scenes with identical history and different random next moves cannot both be predicted exactly by any causal rule.

## Semantic and action paths

The alternative blue-box mode uses a selected ID from the existing NanoDet worker. It adds measured detection age to the chosen lead and rejects observations older than 120 ms or combined leads above 220 ms. A missed detection can recover only on the same ID during a short window. Weak or ambiguous results produce a hold. It never uses the target’s class label as an instruction. The optional link sends fresh bounded coordinates, confidence and velocity on significant directional changes, residual motion or refresh. Only one send is allowed in flight. Numbers are advisory and do not authorize a desktop action.

The production play language independently solves a speed-limited intercept from reliable observations. Let p be target position, v velocity, x the player origin, s its speed, and δ the sum of image age and startup delay. Put q = p + δv − x. The first feasible travel time u satisfies

    (v·v − s²) u² + 2(q·v) u + q·q = 0.

Use the first nonnegative root, with rationalization to reduce cancellation. Reject stale tracks, ambiguous association, invalid speeds, impossible roots and points outside the current view. The host checks the result against the existing play scope. No input is emitted by this numerical primitive. Constant velocity is an assumption over a short horizon.

## Results and falsification

The objective is a hit within 12 pixels at the deadline. All scheduled samples count, including warmup, output holds and obscured frames. The development sweep showed that a first implementation trailed constant velocity. The revised rule used two time windows for curvature, more weight on recent direction and a weighted centroid where coverage permits. Five different random seeds were then evaluated on a high-contrast 320 × 180 disk. The straight and curved development patterns were reused. The paired hidden trials mask six of every 90 observations.

At 70 ms with ticks at 60 Hz the actual lead was five ticks, about 83 ms. On 1,800 new random-direction deadlines, the original general tracker hit 841, the selected tile path hit 1,533 and a simple velocity estimate with the same selected observations hit 1,540. The specialized path spent 0.193 ms median and 0.316 ms at p95 from pixels to local decision, excluding first selection, rendering and outside calls. The velocity baseline shows that the complex decision rule has no established overall accuracy advantage. A fair next test would randomize camera movement, appearance, shapes, object density, sensor noise and delays, with independent clips and devices as sampling units. Frames in a trajectory are correlated.

The separate neural test used 100 prerecorded images at 10 Hz and one simulated preview selection. The first trial exposed permanent loss after a single missed detection. The revised path can reattach to the same track, yet delivered 44 timely predictions on this run versus 45 timely predictions previously. It held on the other 56 frames. The detector's own later boxes are a consistency check. At nine manually annotated future positions only four had timely hits and five were withheld. Do not infer high real-world coverage from the disk results. See practice/evidence for raw measurements.

## Related work

- [Towards Streaming Perception](https://arxiv.org/abs/2005.10420) motivates evaluating predictions when they become usable.
- [Staple, Complementary Learners for Real-Time Tracking](https://openaccess.thecvf.com/content_cvpr_2016/papers/Bertinetto_Staple_Complementary_Learners_CVPR_2016_paper.pdf) is prior work combining appearance cues for tracking.
- [Event-based Vision, A Survey](https://arxiv.org/abs/1904.08405) reviews asynchronous visual sensing. This build uses ordinary raster frames and emits sparse software updates. It does not contain an event camera.
