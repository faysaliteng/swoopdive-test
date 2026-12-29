//! Snake practice, local RGB pixels only. The only possible output is a direction
//! for the isolated web view that supplied the fresh board.
use std::collections::VecDeque;
use std::sync::Mutex;

const COLS: usize = 21;
const ROWS: usize = 15;
const N: usize = COLS * ROWS;
const W: usize = 320;
const H: usize = 258;
type Body = Vec<usize>; // head first
type Mask = [bool; N];

#[derive(Debug, PartialEq, Eq)]
struct Seen {
    occupied: Mask,
    food: usize,
    len: usize,
}
fn pixel(data: &[u8], x: usize, y: usize) -> bool {
    let i = 4 * (W * y + x);
    data[i] < 99 && data[i + 1] < 130 && data[i + 2] < 85 && data[i + 3] > 252
}
fn frame(data: &[u8]) -> bool {
    if data.len() != W * H * 4 {
        return false;
    }
    // The closed border, pitch and aspect ratio are fixed by the test window.
    let mut support = 0;
    for x in (24..294).step_by(18) {
        support += pixel(data, x, 13) as i32 + pixel(data, x, 227) as i32;
    }
    for y in (22..220).step_by(14) {
        support += pixel(data, 11, y) as i32 + pixel(data, 309, y) as i32;
    }
    if support < 50 {
        return false;
    }
    // Sample the plain band between the board and score. Do not treat
    // another site, an error, a dark overlay or an arbitrary grid as play.
    (30..290).step_by(23).all(|x| {
        let i = 4 * (W * 232 + x);
        let [r, g, b, a] = data[i..i + 4] else { return false };
        a > 250 && (108..=210).contains(&r) && g > r && b < r && b > 32
    })
}
fn menu(data: &[u8]) -> bool {
    if !frame(data) {
        return false;
    }
    let ink = |xs: std::ops::Range<usize>, ys: std::ops::Range<usize>| ys.map(|y| xs.clone().filter(|&x| pixel(data, x, y)).count()).sum::<usize>();
    // A level selection is possible only when the title, prompt, all
    // three choices and blank separators are simultaneously visible.
    ink(40..280, 41..98) > 750 && ink(98..223, 117..135) > 140 && ink(36..284, 139..161) < 6 && ink(36..284, 194..215) < 6 && [42..100, 112..182, 197..278].into_iter().all(|xs| (120..1080).contains(&ink(xs, 166..191)))
}
/// # Safety
/// The caller supplies a readable buffer of `len` bytes for this call.
#[no_mangle]
pub unsafe extern "C" fn grid_menu(rgba: *const u8, len: usize) -> i32 {
    if rgba.is_null() || len != W * H * 4 {
        return 0;
    }
    i32::from(menu(unsafe { std::slice::from_raw_parts(rgba, len) }))
}
fn board(data: &[u8]) -> Option<Seen> {
    if !frame(data) {
        return None;
    }
    let mut body = [false; N];
    let mut len = 0;
    let mut food = None;
    for (p, cell) in body.iter_mut().enumerate() {
        let x = 20 + (p % COLS) * 14;
        let y = 22 + (p / COLS) * 14;
        let mut count = 0;
        for dy in y - 6..=y + 6 {
            for dx in x - 6..=x + 6 {
                count += pixel(data, dx, dy) as i32;
            }
        }
        if count >= 141 {
            *cell = true;
            len += 1;
        } else if count >= 24 {
            if food.replace(p).is_some() {
                return None;
            }
        } else if count > 6 {
            return None;
        }
    }
    if len < 2 {
        return None;
    }
    Some(Seen { occupied: body, food: food?, len })
}
fn distance(a: usize, b: usize) -> usize {
    (a % COLS).abs_diff(b % COLS) + (a / COLS).abs_diff(b / COLS)
}
fn dir(a: usize, b: usize) -> i32 {
    if distance(a, b) != 1 {
        return 0;
    }
    match b as i32 - a as i32 {
        -1 => 1,
        1 => 2,
        -21 => 3,
        21 => 4,
        _ => 0,
    }
}
fn adj(p: usize) -> impl Iterator<Item = usize> {
    [p.wrapping_sub(COLS), p + 1, p + COLS, p.wrapping_sub(1)].into_iter().filter(move |&q| q < N && distance(p, q) == 1)
}
fn blocked(body: &[usize], allow_tail: bool) -> Mask {
    let mut mask = [false; N];
    for &p in body.iter().take(body.len() - usize::from(allow_tail)) {
        mask[p] = true;
    }
    mask
}
// BFS over the observed occupancy. Food paths are replayed with the moving
// tail, and rejected if eating closes the last exit.
fn path(start: usize, end: usize, mask: &Mask, order: usize) -> Option<Body> {
    let mut from = [N; N];
    let mut q = VecDeque::from([start]);
    from[start] = start;
    while let Some(p) = q.pop_front() {
        let dirs = [p.wrapping_sub(COLS), p + 1, p + COLS, p.wrapping_sub(1)];
        for j in 0..4 {
            let k = dirs[(j + order) % 4];
            if k >= N || distance(p, k) != 1 || from[k] != N || mask[k] {
                continue;
            }
            from[k] = p;
            if k == end {
                let mut out = vec![k];
                let mut a = k;
                while from[a] != start {
                    a = from[a];
                    out.push(a);
                }
                out.reverse();
                return Some(out);
            }
            q.push_back(k);
        }
    }
    None
}
fn advance(body: &mut Body, p: usize, grow: bool) {
    if !grow {
        body.pop();
    }
    body.insert(0, p);
}
fn tail_path(body: &[usize]) -> Option<Body> {
    if body.len() < 2 {
        return None;
    }
    path(body[0], *body.last()?, &blocked(body, true), 0)
}
// A bipartite 21x15 grid cannot have a 315-cell cycle. The two diagonal
// cells in one corner's 2x2 square share a slot in a 314-cell tour.
// Both alternatives touch the preceding and the following slot. Choose
// the food-bearing one on that visit, without crossing an occupied cell.
const LAP: usize = N - 1;
const MERGE_AT: usize = 145; // calibrated on generated boards, before the free lanes fragment

const fn slot(x: usize, y: usize, w: usize, h: usize) -> usize {
    // Start at (1,0), pass through (0,0) or (1,1), then descend column 0.
    if x == 1 && y == 0 {
        return 0;
    }
    if (x == 0 && y == 0) || (x == 1 && y == 1) {
        return 1;
    }
    if x == 0 {
        return y + 1;
    }
    // Sweep alternating rows from the bottom. Close through the top
    // two rows in alternating columns, ending at (2,0).
    if y >= 2 {
        let offset = if y % 2 == 0 { x - 1 } else { w - 1 - x };
        h + 1 + (h - 1 - y) * (w - 1) + offset
    } else {
        let offset = if x % 2 == 0 { 1 - y } else { y };
        h + 1 + (h - 2) * (w - 1) + 2 * (w - 1 - x) + offset
    }
}

// Both axes, four corners and both directions, computed once at compile time.
const fn lanes() -> [[u16; N]; 16] {
    let mut ranks = [[0; N]; 16];
    let mut kind = 0;
    while kind < 16 {
        let swap = kind & 4 != 0;
        let (w, h) = if swap { (ROWS, COLS) } else { (COLS, ROWS) };
        let mut p = 0;
        while p < N {
            let (mut x, mut y) = if swap {
                (p / COLS, p % COLS)
            } else {
                (p % COLS, p / COLS)
            };
            if kind & 1 != 0 {
                x = w - 1 - x;
            }
            if kind & 2 != 0 {
                y = h - 1 - y;
            }
            let n = slot(x, y, w, h);
            ranks[kind][p] = if kind & 8 == 0 { n } else { LAP - 1 - n } as u16;
            p += 1;
        }
        kind += 1;
    }
    ranks
}
static LANES: [[u16; N]; 16] = lanes();

fn ahead(start: u16, end: u16) -> usize {
    if end >= start {
        (end - start) as usize
    } else {
        LAP - (start - end) as usize
    }
}

fn lane_choice(body: &[usize], food: usize) -> Option<(usize, &'static [u16; N], usize)> {
    let head = body[0];
    let limit = LAP - body.len();
    let mut best = limit.min(3) - 1;
    let mut target = None;
    'lane: for ranks in &LANES {
        let n = ranks[head];
        let mut margin = limit;
        for (i, &p) in body.iter().enumerate().skip(1) {
            // The old tail blocks move 1. Segment i blocks the next
            // len-i moves without growth. Keep extra room for growth
            // where the board allows it and re-evaluate on every sample.
            let arrival = ahead(n, ranks[p]);
            margin = margin.min(arrival.saturating_sub(body.len() - i));
            if margin <= best {
                continue 'lane;
            }
        }
        for p in adj(head) {
            if ahead(n, ranks[p]) == 1 && !body.contains(&p) {
                if margin > best || p == food {
                    target = Some((p, ranks, margin));
                }
                best = margin;
            }
        }
        if best == limit {
            break;
        }
    }
    target
}

// Save moves only if the shortcut and the original lane would meet in
// exactly the same ordered state before touching the observed food. The
// loop is bounded by the board size and never asks for a future target.
fn shortcut(body: &Body, food: usize, ranks: &[u16; N], margin: usize) -> Option<usize> {
    let h = ranks[body[0]];
    let goal = match ahead(h, ranks[food]) {
        0 => LAP,
        n => n,
    };
    let budget = goal
        .saturating_sub(body.len())
        .min(margin.saturating_sub(3));
    if budget < 3 {
        return None;
    }
    let (skip, cell) = adj(body[0])
        .map(|p| (ahead(h, ranks[p]), p))
        .filter(|&(d, p)| d >= 3 && d <= budget && !body.contains(&p))
        .max()?;
    let mut normal = body.clone();
    for _ in 0..skip {
        let p = lane_choice(&normal, food)?.0;
        if p == food {
            return None;
        }
        advance(&mut normal, p, false);
    }
    if normal[0] != cell {
        return None;
    }
    let mut quick = body.clone();
    advance(&mut quick, cell, false);
    for _ in 1..body.len() {
        let p = lane_choice(&normal, food)?.0;
        if p == food || lane_choice(&quick, food)?.0 != p {
            return None;
        }
        advance(&mut normal, p, false);
        advance(&mut quick, p, false);
    }
    (normal == quick).then_some(cell)
}

// Before the penultimate pickup, simulate which two cells would be
// empty after taking it and releasing the tail. With delayed growth,
// either final target can be reached if these cells and the new head
// form a connected three-cell patch.
fn both_exits(body: &[usize], food: usize) -> bool {
    let occupied = blocked(body, false);
    let Some(other) = (0..N).find(|&p| p != food && !occupied[p]) else {
        return false;
    };
    let tail = body[body.len() - 1];
    let direct = distance(food, other) == 1;
    let via_tail = distance(food, tail) == 1;
    (direct && via_tail) || ((direct || via_tail) && distance(other, tail) == 1)
}

fn choose_confirmed(body: &Body, food: usize, step: usize, collected: bool) -> Option<usize> {
    // At two holes a just-confirmed pickup may mean the next step
    // grows the chain. An adjacent final target takes priority then.
    if body.len() == N - 2 && distance(body[0], food) == 1 && (collected || both_exits(body, food))
    {
        return Some(food);
    }
    if (MERGE_AT..LAP).contains(&body.len()) {
        if let Some((next, ranks, margin)) = lane_choice(body, food) {
            if !collected {
                if let Some(p) = shortcut(body, food, ranks, margin) {
                    return Some(p);
                }
            }
            return Some(next);
        }
    }
    fallback(body, food, step)
}

#[cfg(test)]
fn choose(body: &Body, food: usize, step: usize) -> Option<usize> {
    choose_confirmed(body, food, step, false)
}

// A path of length one to the old tail cannot be used. Find a path that
// starts on a square already free, including when evaluating a food route.
fn escape_path(body: &[usize]) -> Option<Body> {
    let tail = *body.last()?;
    if distance(body[0], tail) != 1 {
        return tail_path(body);
    }
    let mask = blocked(body, true);
    for p in adj(body[0]) {
        if p == tail || mask[p] {
            continue;
        }
        if let Some(mut out) = path(p, tail, &mask, 0) {
            out.insert(0, p);
            return Some(out);
        }
    }
    None
}

fn fallback(body: &Body, food: usize, step: usize) -> Option<usize> {
    let head = body[0];
    let mask = blocked(body, false);
    for order in 0..4 {
        if let Some(route) = path(head, food, &mask, (order + step / 48) % 4) {
            let mut future = body.clone();
            for &p in &route {
                advance(&mut future, p, p == food);
            }
            if future.len() == N || escape_path(&future).is_some() {
                return route.first().copied();
            }
        }
    }
    let mut best = None;
    for p in adj(head) {
        if mask[p] {
            continue;
        }
        let mut next = body.clone();
        advance(&mut next, p, p == food);
        let safe = escape_path(&next);
        let reach = blocked(&next, true);
        let onward = path(p, food, &reach, step % 4);
        let score = (safe.is_some(), onward.is_some(), safe.map_or(0, |x| x.len()), N - onward.map_or(N, |x| x.len()), distance(p, food));
        if best.as_ref().is_none_or(|(s, _)| score > *s) {
            best = Some((score, p));
        }
    }
    best.map(|(_, p)| p)
}
#[derive(Default)]
struct Pilot {
    last: Option<Seen>,
    body: Body,
    frames: u32,
    steps: usize,
    apples: u32,
    rejected: u32,
    bridged: u32,
}
fn chain(seen: &Seen, head: usize) -> Option<Body> {
    let mut left = seen.occupied;
    left[head] = false;
    let mut body = vec![head];
    while body.len() < seen.len {
        let mut options = adj(*body.last()?).filter(|&p| left[p]);
        let next = options.next()?;
        if options.next().is_some() {
            return None;
        }
        left[next] = false;
        body.push(next);
    }
    Some(body)
}
// A snapshot can miss a complete move on a busy machine. No more than one
// direction can have been sent since the previous observation. Accept a gap
// only if one straight continuation accounts for EVERY new square, the
// remaining body in order, and any food change. Never act on an inferred frame.
fn reconcile(body: &Body, old: &Seen, next: &Seen, budget: usize) -> Option<(Body, usize, bool)> {
    let extra = next.len.checked_sub(old.len)?;
    if extra > 2 {
        return None;
    }
    let mut matched = None;
    for first in adj(body[0]) {
        let delta = first as isize - body[0] as isize;
        let mut moved = body.clone();
        let mut eaten = false;
        for n in 1..=budget.clamp(1, 3) {
            let head = (moved[0] as isize + delta) as usize;
            if head >= N || distance(moved[0], head) != 1 || moved.contains(&head) {
                break;
            }
            eaten |= head == old.food;
            // Growth is delayed by one tick on the live board. Regardless
            // of order, the latest mask retains this many of the old cells.
            advance(&mut moved, head, n <= extra);
            if n < extra || eaten != (old.food != next.food) || blocked(&moved, false) != next.occupied {
                continue;
            }
            if matched.is_some() {
                return None;
            }
            matched = Some((moved.clone(), n, eaten));
        }
    }
    matched
}
impl Pilot {
    fn observe(&mut self, next: Seen, budget: usize) -> i32 {
        self.frames += 1;
        let Some(old) = self.last.as_ref() else {
            self.last = Some(next);
            return 0;
        };
        if old.occupied == next.occupied {
            return 0;
        }
        let eaten = if self.body.is_empty() {
            let mut additions = (0..N).filter(|&p| next.occupied[p] && !old.occupied[p]);
            let Some(head) = additions.next() else {
                self.rejected += 1;
                return -1;
            };
            if additions.next().is_some() || next.len < old.len || next.len > old.len + 1 || (old.food == head) != (old.food != next.food) {
                self.rejected += 1;
                return -1;
            }
            let Some(recovered) = chain(&next, head) else {
                self.rejected += 1;
                return -1;
            };
            if !old.occupied[recovered[1]] {
                self.rejected += 1;
                return -1;
            }
            self.body = recovered;
            old.food == head
        } else {
            let Some((moved, n, ate)) = reconcile(&self.body, old, &next, budget) else {
                self.rejected += 1;
                return -1;
            };
            self.bridged += (n - 1) as u32;
            self.body = moved;
            ate
        };
        let head = self.body[0];
        if eaten {
            self.apples += 1;
        }
        self.steps += 1;
        let forward = dir(self.body[1], head);
        let best = choose_confirmed(&self.body, next.food, self.steps, head == old.food);
        self.last = Some(next);
        if let Some(target) = best {
            let proposed = dir(head, target);
            if proposed == forward {
                0
            } else {
                proposed
            }
        } else {
            -2
        }
    }
}
static STATE: Mutex<Option<Pilot>> = Mutex::new(None);
#[no_mangle]
pub extern "C" fn grid_reset() {
    if let Ok(mut g) = STATE.lock() {
        *g = Some(Pilot::default());
    }
}
// Returns -3 for unrecognized pixels, -2 for no move, -1 for a discontinuity,
// 0 for no keystroke, 1..4 for one arrow. The host checks age before dispatch.
/// # Safety
/// Caller supplies separate readable RGBA bytes and writable aligned u32
/// counters, valid for the specified sizes for the duration of this call.
#[no_mangle]
pub unsafe extern "C" fn grid_read(rgba: *const u8, len: usize, stats: *mut u32, capacity: usize, budget: usize) -> i32 {
    if rgba.is_null() || stats.is_null() || len != W * H * 4 || capacity != 7 {
        return -3;
    }
    let pixels = unsafe { std::slice::from_raw_parts(rgba, len) };
    let Ok(mut g) = STATE.lock() else {
        return -3;
    };
    let Some(p) = g.as_mut() else {
        return -3;
    };
    let command = match board(pixels) {
        Some(b) => p.observe(b, budget),
        None => -3,
    };
    let observed = if p.body.len() >= 2 { dir(p.body[1], p.body[0]) as u32 } else { 0 };
    let counts = [p.frames, p.steps as u32, p.apples, p.body.len() as u32, p.rejected, observed, p.bridged];
    unsafe {
        std::ptr::copy_nonoverlapping(counts.as_ptr(), stats, counts.len());
    }
    command
}
#[cfg(test)]
mod tests {
    use super::*;
    fn seen(b: &[usize], food: usize) -> Seen {
        Seen { occupied: blocked(b, false), food, len: b.len() }
    }
    #[test]
    fn no_wrapping() {
        assert_eq!(dir(20, 21), 0);
        assert_eq!(adj(0).collect::<Vec<_>>(), [1, 21]);
    }
    #[test]
    fn no_actions_without_fresh_pixels() {
        let mut p = Pilot::default();
        for _ in 0..4 {
            assert_eq!(p.observe(seen(&[2, 23, 44], 45), 1), 0);
        }
        assert_eq!(p.observe(seen(&[23, 44, 65], 45), 1), 2);
        assert_eq!(p.observe(seen(&[65, 86, 107], 45), 1), -1);
        assert!(board(&vec![0; W * H * 4]).is_none());
    }
    #[test]
    fn avoids_neck() {
        let b = vec![22, 23, 24];
        assert_ne!(choose(&b, 25, 0), Some(23));
    }
    #[test]
    fn food_counts_only_after_confirmed_head() {
        let mut p = Pilot::default();
        p.observe(seen(&[4, 25, 46], 88), 1);
        p.observe(seen(&[25, 46, 67], 88), 1);
        assert_eq!(p.apples, 0);
        p.observe(seen(&[25, 46, 67, 88], 90), 1);
        assert_eq!(p.apples, 1);
    }
    #[test]
    fn gated_gap_after_food() {
        let a: Body = (299..=311).collect();
        let b: Body = (297..=310).collect();
        let old = seen(&a, 298);
        let next = seen(&b, 311);
        assert!(reconcile(&a, &old, &next, 1).is_none());
        assert_eq!(reconcile(&a, &old, &next, 2), Some((b.clone(), 2, true)));
        assert!(reconcile(&a, &old, &seen(&b[..11], 311), 3).is_none());
    }
    #[test]
    fn no_gap_with_unseen_turn_or_moved_food() {
        let b = vec![3, 2, 1];
        let old = seen(&b, 25);
        assert!(reconcile(&b, &old, &seen(&[25, 4, 3], 76), 3).is_none());
        assert!(reconcile(&b, &old, &seen(&[5, 4, 3], 76), 3).is_none());
        assert!(reconcile(&b, &old, &seen(&[7, 6, 5], 25), 100).is_none());
    }
}

#[cfg(test)]
mod lane_tests {
    use super::*;
    #[test]
    fn all_lane_edges_are_physical_neighbors() {
        for ranks in &LANES {
            let mut cells = vec![vec![]; LAP];
            for (p, &r) in ranks.iter().enumerate() {
                cells[r as usize].push(p);
            }
            assert_eq!(cells.iter().filter(|v| v.len() == 2).count(), 1);
            for (i, slot) in cells.iter().enumerate() {
                assert!(!slot.is_empty());
                for &a in slot {
                    for &b in &cells[(i + 1) % LAP] {
                        assert_eq!(distance(a, b), 1);
                    }
                }
            }
        }
    }
    #[test]
    fn both_corner_choices_are_reachable_with_two_holes() {
        for ranks in &LANES {
            let mut cells = vec![vec![]; LAP];
            for (p, &r) in ranks.iter().enumerate() {
                cells[r as usize].push(p);
            }
            let split = cells.iter().position(|v| v.len() == 2).unwrap();
            let body: Body = (1..LAP)
                .map(|d| cells[(split + LAP - d) % LAP][0])
                .collect();
            for &food in &cells[split] {
                assert_eq!(choose(&body, food, 1), Some(food));
            }
        }
    }
    fn two_holes(ranks: &[u16; N], head: usize, omitted: usize) -> Body {
        let mut order = [N; LAP];
        for (p, &r) in ranks.iter().enumerate() {
            if p != omitted {
                order[r as usize] = p;
            }
        }
        let start = ranks[head] as usize;
        (0..N - 2).map(|d| order[(start + LAP - d) % LAP]).collect()
    }
    #[test]
    fn identical_board_needs_the_last_pickup_signal() {
        let body = two_holes(&LANES[0], COLS, 0);
        assert!(!both_exits(&body, 0));
        assert_eq!(choose_confirmed(&body, 0, 12, true), Some(0));
        assert_eq!(choose_confirmed(&body, 0, 12, false), Some(2 * COLS));
    }
    #[test]
    fn connected_final_bend_avoids_an_extra_lap() {
        let body = two_holes(&LANES[8], 1, COLS + 1);
        assert!(both_exits(&body, COLS + 1));
        assert_eq!(choose_confirmed(&body, COLS + 1, 12, false), Some(COLS + 1));
    }
    #[test]
    fn shortcut_rejoins_the_complete_order_before_the_food() {
        let mut order = [N; LAP];
        for (p, &r) in LANES[0].iter().enumerate() {
            if p != 0 {
                order[r as usize] = p;
            }
        }
        let mut found = false;
        for head in 0..LAP {
            let body: Body = (0..MERGE_AT)
                .map(|d| order[(head + LAP - d) % LAP])
                .collect();
            let food = order[(head + LAP - MERGE_AT) % LAP];
            let Some((primary, ranks, margin)) = lane_choice(&body, food) else {
                continue;
            };
            let Some(jump) = shortcut(&body, food, ranks, margin) else {
                continue;
            };
            assert_ne!(primary, jump);
            assert_eq!(choose_confirmed(&body, food, 1, true), Some(primary));
            let (mut original, mut quick) = (body.clone(), body.clone());
            let mut steps = [0, 0];
            for index in 0..2 {
                let b = if index == 0 {
                    &mut original
                } else {
                    &mut quick
                };
                if index == 1 {
                    advance(b, jump, false);
                    steps[index] += 1;
                }
                for _ in 0..LAP {
                    let p = lane_choice(b, food).unwrap().0;
                    if p == food {
                        break;
                    }
                    advance(b, p, false);
                    steps[index] += 1;
                }
            }
            assert!(steps[1] < steps[0] && steps[0] < LAP);
            assert_eq!(quick, original);
            found = true;
            break;
        }
        assert!(found);
    }
    #[test]
    fn occupied_tail_does_not_count_as_an_exit() {
        let trapped = vec![0, 1, 22, 21];
        assert_eq!(tail_path(&trapped), Some(vec![21]));
        assert_eq!(escape_path(&trapped), None);
        assert_eq!(choose(&trapped, 44, 0), None);
    }
}
