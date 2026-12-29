//! Snake practice, local RGB pixels only. The only possible output is a direction
//! for the selected game window that supplied the fresh board.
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
    let mut dense = false;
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
            dense |= count > 166;
        } else if count >= 24 {
            if food.replace(p).is_some() {
                return None;
            }
        } else if count > 6 {
            return None;
        }
    }
    if len < 2 || (food.is_none() && dense) {
        return None;
    }
    // N is an absent food marker. Only the exact pickup transition below
    // may use it. It is never passed to a route planner or used as an index.
    Some(Seen { occupied: body, food: food.unwrap_or(N), len })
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
const MERGE_AT: usize = 125; // calibrated on generated boards, before the free lanes fragment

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
// This is an ordering of cells, not a queue of future commands. The
// reconciled, ordered body has to match on every accepted observation.
#[derive(Clone, PartialEq, Eq, Default)]
struct RoutePolicy {
    tour: Option<Tour>,
}

// order[0] is the current head. Entries 1..=free are the empty portion
// of the ring. The remaining entries are tail through neck in that order.
// Either of two physical cells fits at slot. The unused one is spare.
#[derive(Clone, PartialEq, Eq)]
struct Tour {
    order: [usize; LAP],
    spare: usize,
    slot: usize,
    goal: usize,
    previous_len: usize,
    delayed: bool,
}

impl Tour {
    fn new(body: &Body, ranks: &[u16; N]) -> Option<Self> {
        let mut order = [N; LAP];
        let (mut slot, mut spare) = (N, N);
        let occupied = blocked(body, false);
        for (p, &rank) in ranks.iter().enumerate() {
            let at = ahead(ranks[body[0]], rank);
            if order[at] == N {
                order[at] = p;
            } else {
                slot = at;
                if occupied[p] {
                    spare = order[at];
                    order[at] = p;
                } else {
                    spare = p;
                }
            }
        }
        let tour = Self {
            order,
            slot,
            spare,
            goal: N,
            previous_len: 0,
            delayed: false,
        };
        (tour.valid() && tour.matches(body)).then_some(tour)
    }
    fn matches(&self, body: &[usize]) -> bool {
        body.iter()
            .enumerate()
            .all(|(i, &p)| self.order[(LAP - i) % LAP] == p)
    }
    fn valid(&self) -> bool {
        if self.slot >= LAP || self.spare >= N {
            return false;
        }
        let mut seen = [false; N];
        seen[self.spare] = true;
        for (i, &p) in self.order.iter().enumerate() {
            if p >= N || seen[p] || distance(p, self.order[(i + 1) % LAP]) != 1 {
                return false;
            }
            seen[p] = true;
        }
        distance(self.spare, self.order[(self.slot + LAP - 1) % LAP]) == 1
            && distance(self.spare, self.order[(self.slot + 1) % LAP]) == 1
    }
    // Two pairs of facing edges permit a change without touching the
    // occupied arc. Cut out the loop i+1..=j by joining i to j+1. Reopen
    // that loop at a and insert it after k, in either direction. Only keep
    // strict improvements to the currently visible target. No successor
    // placement or pixel other than the accepted observation is consulted.
    fn shorten(&mut self, free: usize, food: usize) -> bool {
        let mut rank = [N; N];
        for (i, &p) in self.order.iter().enumerate() {
            rank[p] = i;
        }
        let current = rank[food];
        if current > free || current < 3 || free < 5 {
            return false;
        }
        let mut best = current;
        let mut change = None;
        let row = &self.order;
        // Preserve the two switchable edges at slot in both edits.
        for i in 0..current.min(free - 3) {
            if i == self.slot || i + 1 == self.slot {
                continue;
            }
            for c in adj(row[i]) {
                let end = rank[c];
                if end > free + 1 || end < i + 5 || end == self.slot || end - 1 == self.slot {
                    continue;
                }
                let j = end - 1;
                if distance(row[i + 1], row[j]) != 1 {
                    continue;
                }
                let len = j - i;
                if current > j && current - len >= best {
                    continue;
                }
                for a in i + 1..=j {
                    if a == self.slot {
                        continue;
                    }
                    for p in adj(row[a]) {
                        let k = rank[p];
                        if k > free || k == self.slot || k + 1 == self.slot || (k >= i && k <= j) {
                            continue;
                        }
                        if current > j && k < current {
                            continue;
                        }
                        // If k follows the removed loop, its index moved.
                        let base = if k < i { k } else { k - len };
                        if current <= j && base + 1 >= best {
                            continue;
                        }
                        let prev = if a == i + 1 { j } else { a - 1 };
                        let next = if a == j { i + 1 } else { a + 1 };
                        for (t, back) in [(prev, false), (next, true)] {
                            if t == self.slot || distance(row[t], row[k + 1]) != 1 {
                                continue;
                            }
                            let cost = if current > j {
                                current - len
                            } else {
                                let steps = if back {
                                    (a + len - current) % len
                                } else {
                                    (current + len - a) % len
                                };
                                base + 1 + steps
                            };
                            if cost < best {
                                best = cost;
                                change = Some((i, j, k, a, back));
                            }
                        }
                    }
                }
            }
        }
        let Some((i, j, k, a, back)) = change else {
            return false;
        };
        let mut patch = [N; LAP];
        let mut n = 0;
        for (pos, &cell) in row.iter().enumerate() {
            if pos > i && pos <= j {
                continue;
            }
            patch[n] = cell;
            n += 1;
            if k == pos {
                let mut v = a;
                for _ in i + 1..=j {
                    patch[n] = row[v];
                    n += 1;
                    v = if back {
                        if v == i + 1 {
                            j
                        } else {
                            v - 1
                        }
                    } else if v == j {
                        i + 1
                    } else {
                        v + 1
                    };
                }
            }
        }
        let Some(slot) = patch.iter().position(|&x| x == row[self.slot]) else {
            return false;
        };
        let candidate = Self {
            order: patch,
            slot,
            spare: self.spare,
            goal: food,
            previous_len: self.previous_len,
            delayed: self.delayed,
        };
        // Revalidate the whole ring and both interchangeable cells before
        // committing. The head and all observed body positions must agree.
        if !candidate.valid()
            || patch[best] != food
            || patch[0] != row[0]
            || patch[free + 1..] != row[free + 1..]
        {
            return false;
        }
        *self = candidate;
        true
    }
    fn decide(&mut self, body: &Body, food: usize, step: usize) -> Option<usize> {
        let index = self.order.iter().position(|&x| x == body[0])?;
        self.order.rotate_left(index);
        self.slot = (self.slot + LAP - index) % LAP;
        if !self.matches(body) {
            return None;
        }
        let free = LAP - body.len();
        // A pickup without immediate growth, or growth while the target
        // stays fixed, is evidence of the delayed rule on this same ring.
        let pickup = self.goal == body[0];
        self.delayed |= (pickup && self.previous_len == body.len())
            || (self.goal == food && self.previous_len + 1 == body.len());
        self.previous_len = body.len();
        if pickup && self.delayed && (3..=4).contains(&free) {
            let mut plan = self.clone();
            let mut budget = Self::END_BUDGET;
            if plan.reserve_end(free, food, &mut budget) && plan.valid() && plan.matches(body) {
                *self = plan;
            }
        }
        if self.spare == food && self.slot > 0 && self.slot <= free {
            std::mem::swap(&mut self.spare, &mut self.order[self.slot]);
        }
        // Tail releases may open a shorter route to the same target.
        // Bound each pass and amortize the search over fresh samples.
        if self.goal != food || step % 4 == 0 {
            self.goal = food;
            for _ in 0..3 {
                if !self.shorten(free, food) {
                    break;
                }
            }
        }
        let p = self.order[1];
        (distance(p, body[0]) == 1 && !body.contains(&p)).then_some(p)
    }
}

impl Tour {
    // At most the two last choices before pickup 310. The budget limits
    // hypothetical positions checked per accepted observation.
    const END_BUDGET: usize = 24;

    fn alternate(&self, i: usize) -> bool {
        distance(self.spare, self.order[(i + LAP - 1) % LAP]) == 1
            && distance(self.spare, self.order[(i + 1) % LAP]) == 1
    }
    fn exchange(&mut self, i: usize) {
        self.slot = i;
        std::mem::swap(&mut self.spare, &mut self.order[i]);
    }

    // With delayed growth, after pickup 310 at i the two following
    // positions and the spare are empty. If the spare touches the second
    // position, or both the first and third, either final vacancy remains
    // reachable for all three possible next targets.
    fn covered(&self, free: usize, i: usize, swap: bool, budget: &mut usize) -> bool {
        if free == 3 {
            let spare = if swap { self.order[i] } else { self.spare };
            let near = |d| distance(spare, self.order[(i + d) % LAP]) == 1;
            return near(2) || (near(1) && near(3));
        }
        // One pickup earlier, require coverage for every possible placement
        // of pickup 310. Each branch has its own copy. No prediction of
        // which target will actually appear enters the decision.
        let mut future = self.clone();
        if swap {
            future.exchange(i);
        }
        future.order.rotate_left(i);
        future.slot = (future.slot + LAP - i) % LAP;
        for target in future.order[1..free].iter().copied().chain([future.spare]) {
            if !future.clone().reserve_end(free - 1, target, budget) {
                return false;
            }
        }
        true
    }

    fn reserve_spare(&mut self, free: usize, budget: &mut usize) -> bool {
        if self.covered(free, self.slot, true, budget) {
            return true;
        }
        for d in 1..=LAP {
            let i = d % LAP;
            if i != self.slot && self.alternate(i) && self.covered(free, i, true, budget) {
                self.slot = i;
                return true;
            }
        }
        false
    }

    // Favor the existing route. Only a complete coverage check permits a
    // new bend. The legal exchange must use the same two neighboring cells.
    fn reserve_end(&mut self, free: usize, food: usize, budget: &mut usize) -> bool {
        if !(3..=4).contains(&free) || *budget == 0 {
            return false;
        }
        *budget -= 1;
        if self.spare == food {
            return self.reserve_spare(free, budget);
        }
        let Some(k) = (1..=free).find(|&j| self.order[j] == food) else {
            return false;
        };
        if self.covered(free, k, false, budget) {
            return true;
        }
        for i in 1..=k {
            if !self.alternate(i) {
                continue;
            }
            let mut candidate = self.clone();
            candidate.exchange(i);
            let safe = if i == k {
                candidate.reserve_spare(free, budget)
            } else {
                candidate.covered(free, k, false, budget)
            };
            if safe {
                *self = candidate;
                return true;
            }
        }
        false
    }
}

impl RoutePolicy {
    fn choose(&mut self, body: &Body, food: usize, step: usize, collected: bool) -> Option<usize> {
        // A missing or ambiguous target cannot drive a cached route.
        if !(2..N).contains(&body.len()) || food >= N || body.contains(&food) {
            self.tour = None;
            return None;
        }
        if body.len() == N - 2
            && distance(body[0], food) == 1
            && (collected || both_exits(body, food))
        {
            self.tour = None;
            return Some(food);
        }
        if (MERGE_AT..LAP).contains(&body.len()) {
            if self.tour.is_none() {
                if let Some((_, ranks, margin)) = lane_choice(body, food) {
                    if margin == LAP - body.len() {
                        self.tour = Tour::new(body, ranks);
                    }
                }
            }
            if let Some(tour) = self.tour.as_mut() {
                if let Some(p) = tour.decide(body, food, step) {
                    return Some(p);
                }
            }
        }
        self.tour = None;
        let next = choose_confirmed(body, food, step, collected)?;
        // Early food routes can appear safe only because they assume that
        // the tail moves at once. Just after a pickup, favor a turn with an
        // escape in both growth models if retaining the tail cuts us off.
        if body.len() < MERGE_AT && collected {
            let open = |p, grow| {
                let mut after = body.clone();
                advance(&mut after, p, grow);
                escape_path(&after).is_some()
            };
            if !open(next, true) {
                for p in adj(body[0]) {
                    if p != next
                        && !body.contains(&p)
                        && open(p, true)
                        && (p == food || open(p, false))
                    {
                        return Some(p);
                    }
                }
            }
        }
        Some(next)
    }
}

#[derive(Default)]
struct Pilot {
    route: RoutePolicy,
    last: Option<Seen>,
    body: Body,
    frames: u32,
    steps: usize,
    apples: u32,
    rejected: u32,
    bridged: u32,
    forced_turns: u32,
    pending_growth: Option<usize>,
    // Set only by a measured landing on the last known target.
    last_pickup: bool,
    closed: bool,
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
    // At the end of a delayed-growth game the last arrow can land after
    // the food disappears. Confirm the whole retained body and exactly
    // the commanded adjacent square. The remaining vacancy must be out
    // of reach. This accepts a measurement only, never a key or a pickup.
    fn closed_growth(&mut self, next: &Seen) -> bool {
        let (Some(old), Some(cell)) = (&self.last, self.pending_growth) else { return false };
        if !self.last_pickup || self.apples as usize != N - 4 || self.body.len() != N - 2 ||
            old.len != self.body.len() || old.food != N || next.food != N || next.len != N - 1 ||
            cell >= N || distance(self.body[0], cell) != 1 || old.occupied[cell] ||
            blocked(&self.body, false) != old.occupied || adj(cell).any(|p| !next.occupied[p]) {
            return false;
        }
        let mut occupied = old.occupied;
        occupied[cell] = true;
        if occupied != next.occupied {
            return false;
        }
        advance(&mut self.body, cell, true);
        self.frames += 1;
        self.steps += 1;
        self.pending_growth = None;
        self.last_pickup = false;
        self.closed = true;
        true
    }

    // A pickup can paint the new head before the next food appears. Do
    // nothing unless EVERY body pixel cell matches a single physical step
    // onto the last visible food, and continuing straight would collide.
    // The tail is unavailable during the next growth step. Never guess the
    // next food location. Only choose an exit from the observed body.
    fn forced_exit(&mut self, next: Seen) -> i32 {
        let Some(old) = &self.last else { return -3 };
        // Two adjacent pickups retain the previous tail. A longer mask is
        // evidence only when the preceding step really ended on its food,
        // and any earlier forced exit led to this exact cell.
        let grew = self.last_pickup;
        if self.body.len() < 3 || self.body.len() != old.len || old.food >= N ||
            self.pending_growth.is_some_and(|p| p != old.food) ||
            distance(self.body[0], old.food) != 1 || old.occupied[old.food] ||
            next.len != old.len + usize::from(grew) || !next.occupied[old.food] {
            return -3;
        }
        let mut moved = self.body.clone();
        advance(&mut moved, old.food, grew);
        if blocked(&moved, false) != next.occupied {
            return -3;
        }
        let forward = dir(self.body[0], old.food);
        let free: Vec<_> = adj(old.food).filter(|&p| !next.occupied[p]).collect();
        // A visible final target may be consumed without a successor.
        // Count only an exact head and tail transition onto that target.
        // A full-looking board alone never gives credit for food.
        if self.apples as usize == N - 4 && moved.len() >= N - 1 && free.is_empty() {
            self.frames += 1;
            self.steps += 1;
            self.apples += 1;
            self.body = moved;
            self.last = Some(next);
            self.closed = true;
            self.pending_growth = None;
            self.last_pickup = false;
            return 0;
        }
        // If a straight continuation is the sole opening at two vacant
        // cells, record the pickup and await the next measured landing.
        // Never send an arrow or assume the other vacancy contains food.
        if self.apples as usize == N - 5 && moved.len() == N - 2 && !grew &&
            free.len() == 1 && dir(old.food, free[0]) == forward {
            self.frames += 1;
            self.steps += 1;
            self.apples += 1;
            self.body = moved;
            self.last = Some(next);
            self.pending_growth = Some(free[0]);
            self.last_pickup = true;
            return 0;
        }
        if free.is_empty() || free.iter().any(|&p| dir(old.food, p) == forward) {
            return -3;
        }
        // A route remains usable only if the previous whole ordered body,
        // this observed pickup and the following physical edge all match.
        let planned = self.route.tour.as_ref().and_then(|tour| {
            (tour.valid() && tour.matches(&self.body) && tour.order[1] == old.food &&
             free.contains(&tour.order[2])).then_some(tour.order[2])
        });
        let cell = if let Some(p) = planned {
            p
        } else if free.len() == 1 {
            free[0]
        } else {
            // Both perpendicular exits are open. Require an escape after
            // retaining the tail. Prefer more room before the next turn.
            let exits = free.into_iter().filter_map(|p| {
                let mut after = moved.clone();
                advance(&mut after, p, true);
                escape_path(&after)?;
                let delta = p as isize - old.food as isize;
                let mut cursor = p;
                let mut room = 0;
                loop {
                    let q = (cursor as isize + delta) as usize;
                    if q >= N || distance(q, cursor) != 1 || next.occupied[q] { break }
                    cursor = q;
                    room += 1;
                }
                Some((room, p))
            });
            let Some((_, p)) = exits.max() else { return -3 };
            p
        };
        let steer = dir(old.food, cell);
        self.frames += 1;
        self.steps += 1;
        if planned.is_none() { self.route = RoutePolicy::default(); }
        self.pending_growth = Some(cell);
        self.last_pickup = true;
        self.forced_turns += 1;
        self.apples += 1;
        self.body = moved;
        self.last = Some(next);
        steer
    }

    fn observe(&mut self, next: Seen, budget: usize) -> i32 {
        if self.closed { return -3; }
        if next.food == N {
            if self.closed_growth(&next) {
                self.last = Some(next);
                return 0;
            }
            return self.forced_exit(next);
        }
        self.frames += 1;
        if let Some(old) = self.last.as_mut().filter(|_| self.pending_growth.is_some()) {
            // Resume on the same board with the newly visible target, or
            // one exact growth step through the commanded opening. Check
            // that step even if the food reappears before the next tick.
            if old.occupied != next.occupied {
                let exact = self.pending_growth.is_some_and(|p| !old.occupied[p] && next.occupied[p]) &&
                    next.len == old.len + 1 &&
                    self.body.iter().all(|&p| next.occupied[p]);
                if !exact {
                    self.rejected += 1;
                    return -1;
                }
                self.pending_growth = None;
            }
            if old.food == N { old.food = next.food; }
        }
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
        self.last_pickup = eaten && head == old.food;
        let best = self.route.choose(&self.body, next.food, self.steps, self.last_pickup);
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
// The last observed head, for the visual cursor only. No predicted inputs.
#[no_mangle]
pub extern "C" fn grid_head() -> i32 {
    STATE.lock().ok().and_then(|g| g.as_ref().and_then(|p| p.body.first().copied()))
        .filter(|&i| i < N).map_or(-1, |i| i as i32)
}
#[no_mangle]
pub extern "C" fn grid_forced_turns() -> u32 {
    STATE.lock().ok().and_then(|g| g.as_ref().map(|p| p.forced_turns)).unwrap_or(0)
}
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

    fn corner_pickup() -> Pilot {
        let b = vec![1,2,3,4];
        Pilot { last: Some(seen(&b, 0)), body:b, ..Pilot::default() }
    }
    #[test]
    fn exact_forced_corner_exit_during_a_pickup_only_once() {
        let mut p=corner_pickup();
        assert_eq!(p.observe(seen(&[0,1,2,3],N),1),4);
        assert_eq!(p.observe(seen(&[0,1,2,3],N),1),-3);
        assert_eq!(p.observe(seen(&[0,1,2,3],47),1),0);
        assert!(p.observe(seen(&[21,0,1,2,3],47),1)>=0);
        assert_eq!((p.forced_turns,p.apples,p.steps,p.rejected),(1,1,2,0));
    }
    #[test]
    fn only_a_verified_growth_can_bridge_the_pickup_animation() {
        let mut p=corner_pickup();
        assert_eq!(p.observe(seen(&[0,1,2,3],N),1),4);
        assert!(p.observe(seen(&[21,0,1,2,3],83),2)>=0);
        assert_eq!(p.body, [21,0,1,2,3]);
        assert_eq!(p.apples,1);
        for b in [&[21,0,1,2][..], &[21,0,1,2,7], &[22,0,1,2,3], &[42,21,0,1,2]] {
            let mut p=corner_pickup();
            assert_eq!(p.observe(seen(&[0,1,2,3],N),1),4);
            assert_eq!(p.observe(seen(b,83),2),-1);
        }
    }
    #[test]
    fn consecutive_pickup_retains_exact_previous_tail_once() {
        let b=vec![2,3,4,5];
        let mut p=Pilot{last:Some(seen(&b,1)),body:b,..Pilot::default()};
        assert!(p.observe(seen(&[1,2,3,4],0),1)>=0);
        assert!(p.last_pickup);
        // Missing the tail, a wrong tail, or an extra cell are all unsafe.
        for b in [&[0,1,2,3][..], &[0,1,2,3,24], &[0,1,2,3,4,5]] {
            assert_eq!(p.observe(seen(b,N),1),-3);
        }
        assert_eq!(p.observe(seen(&[0,1,2,3,4],N),1),4);
        assert_eq!(p.observe(seen(&[0,1,2,3,4],N),1),-3);
        assert_eq!(p.pending_growth,Some(21));
        assert!(p.observe(seen(&[21,0,1,2,3,4],90),1)>=0);
        assert!(!p.last_pickup);
        assert_eq!((p.forced_turns,p.apples,p.steps,p.rejected),(1,2,3,0));
    }
    #[test]
    fn consecutive_pickup_must_respect_outstanding_turn() {
        let mut p=corner_pickup();
        p.last_pickup=true;
        p.pending_growth=Some(22);
        assert_eq!(p.observe(seen(&[0,1,2,3,4],N),1),-3);
        assert_eq!((p.forced_turns,p.apples),(0,0));
    }
    #[test]
    fn missing_food_alone_never_confers_control() {
        let mut p=corner_pickup();
        for b in [&[0,1,2,5][..], &[0,1,2,3,4], &[1,2,3,4], &[2,3,4,5]] {
            assert_eq!(p.observe(seen(b,N),3),-3);
        }
        let b=vec![23,24,25,26];
        let mut open=Pilot{last:Some(seen(&b,22)),body:b,..Pilot::default()};
        assert_eq!(open.observe(seen(&[22,23,24,25],N),1),-3);
        assert_eq!((p.steps,p.apples,open.steps,open.apples),(0,0,0,0));
        assert_eq!(Pilot::default().observe(seen(&[2,3],N),1),-3);
    }
    #[test]
    fn edge_pickup_selects_a_verified_exit_and_requires_that_exact_growth() {
        for reveal in [false,true] {
            for landing in [0,42] {
                let b=vec![22,23,24,25];
                let mut p=Pilot{last:Some(seen(&b,21)),body:b,..Pilot::default()};
                assert_eq!(p.observe(seen(&[21,22,23,24],N),1),4);
                assert_eq!(p.pending_growth, Some(42));
                if reveal { assert_eq!(p.observe(seen(&[21,22,23,24],47),1),0); }
                let outcome=p.observe(seen(&[landing,21,22,23,24],47),1);
                if landing==42 {
                    assert!(outcome>=0);
                    assert_eq!(p.pending_growth,None);
                    assert_eq!(p.body, [42,21,22,23,24]);
                } else { assert_eq!(outcome,-1); }
            }
        }
    }
    fn near_end() -> Body {
        (0..N).map(|p| if (p / COLS) % 2 == 0 { p } else {
            p / COLS * COLS + COLS - 1 - p % COLS
        }).collect()
    }
    fn end_pilot(order: &Body) -> Pilot {
        let body = order[1..N-1].to_vec();
        Pilot { last: Some(seen(&body, N)), body, last_pickup: true,
            apples: (N-4) as u32, pending_growth: Some(order[0]), ..Pilot::default() }
    }
    #[test]
    fn last_forced_landing_needs_the_entire_mask_and_never_awards_a_pickup() {
        let order = near_end();
        let mut p = end_pilot(&order);
        assert_eq!(p.observe(seen(&order[1..],N),1),-3);
        assert_eq!(p.observe(seen(&order[..N-2],N),1),-3);
        assert_eq!(p.observe(seen(&order,N),1),-3);
        assert_eq!((p.steps,p.frames),(0,0));
        assert_eq!(p.observe(seen(&order[..N-1],N),1),0);
        assert_eq!(p.body,order[..N-1]);
        assert_eq!(p.observe(seen(&order[..N-1],N),1),-3);
        assert_eq!(p.observe(seen(&order[..N-1],N-1),1),-3);
        assert_eq!((p.steps,p.frames,p.apples,p.forced_turns),(1,1,311,0));
    }
    #[test]
    fn a_reachable_remaining_vacancy_does_not_close_the_board() {
        let order = near_end();
        for variant in 0..5 {
            let mut p = end_pilot(&order);
            match variant {
                0 => p.last_pickup = false,
                1 => p.pending_growth = Some(2),
                2 => p.pending_growth = None,
                3 => p.apples -= 1,
                _ => p.pending_growth = Some(N),
            }
            assert_eq!(p.observe(seen(&order[..N-1],N),1),-3);
            assert!(!p.closed);
        }
        let mut p = end_pilot(&order);
        // A genuine contiguous chain with the sole vacancy at square 0
        // and a landing on 1 still has an open neighbor.
        p.pending_growth=Some(1);
        p.body=order[2..].to_vec();
        p.last=Some(seen(&p.body,N));
        assert_eq!(p.observe(seen(&order[1..],N),1),-3);
        assert!(!p.closed);
    }
    #[test]
    fn the_only_straight_opening_needs_no_key_and_both_landings_are_verified() {
        let order = near_end();
        let body = order[2..].to_vec();
        let mut p = Pilot {last: Some(seen(&body,1)),body,apples:310,..Pilot::default()};
        assert_eq!(p.observe(seen(&order[1..N-1],N),1),0);
        assert_eq!((p.steps,p.pending_growth,p.apples),(1,Some(0),311));
        assert_eq!(p.observe(seen(&order[..N-1],N),1),0);
        assert!(p.closed);
        assert_eq!((p.steps,p.apples,p.forced_turns),(2,311,0));
    }
    #[test]
    fn a_final_pickup_still_needs_a_previously_visible_target() {
        let order = near_end();
        let mut p = end_pilot(&order);
        p.last=Some(seen(&p.body,0));
        assert_eq!(p.observe(seen(&order[1..],N),1),-3);
        assert_eq!(p.apples,311);
        assert_eq!(p.observe(seen(&order[..N-1],N),1),0);
        assert_eq!(p.observe(seen(&order[..N-1],N),1),-3);
        assert_eq!((p.steps,p.apples,p.forced_turns),(1,312,0));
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

#[cfg(test)]
mod route_tests {
    use super::*;
    fn aligned(ranks: &[u16; N], head: usize, len: usize) -> Body {
        let mut order = [N; LAP];
        for (p, &r) in ranks.iter().enumerate() {
            order[r as usize] = p;
        }
        (0..len).map(|d| order[(head + LAP - d) % LAP]).collect()
    }
    #[test]
    fn shorter_paths_preserve_every_observed_cell_and_both_alternatives() {
        for ranks in &LANES {
            let mut shortened = 0;
            for head in [0, 19, 85, 174, 231, 300] {
                for len in [MERGE_AT, 190, 255, 300] {
                    let body = aligned(ranks, head, len);
                    let original = Tour::new(&body, ranks).unwrap();
                    let free = LAP - len;
                    for target in (4..=free).step_by(13) {
                        let mut tour = original.clone();
                        let food = tour.order[target];
                        if tour.shorten(free, food) {
                            shortened += 1;
                            assert!(tour.valid() && tour.matches(&body));
                            assert!(tour.order[1..target].contains(&food));
                            assert_eq!(tour.spare, original.spare);
                            assert_eq!(tour.order[tour.slot], original.order[original.slot]);
                        } else {
                            assert!(tour == original);
                        }
                    }
                }
            }
            assert!(shortened > 0);
        }
    }
    #[test]
    fn a_target_on_the_spare_remains_reachable_with_a_full_lane() {
        for ranks in &LANES {
            let mut body = aligned(ranks, 47, N - 2);
            let mut tour = Tour::new(&body, ranks).unwrap();
            let food = tour.spare;
            for step in 1..=LAP {
                let p = tour.decide(&body, food, step).unwrap();
                assert!(distance(p, body[0]) == 1 && !body.contains(&p));
                advance(&mut body, p, false);
                if p == food {
                    break;
                }
            }
            assert_eq!(body[0], food);
        }
    }
    #[test]
    fn different_order_or_invalid_target_cannot_replay_a_cached_turn() {
        let ranks = &LANES[0];
        let body = aligned(ranks, 24, 180);
        let mut tour = Tour::new(&body, ranks).unwrap();
        let mut changed = body.clone();
        let corner = changed
            .iter()
            .position(|&p| p == tour.order[tour.slot])
            .unwrap();
        changed[corner] = tour.spare;
        assert!(changed
            .windows(2)
            .all(|pair| distance(pair[0], pair[1]) == 1));
        assert_eq!(tour.decide(&changed, tour.order[1], 1), None);
        for invalid in [N, body[12]] {
            let mut policy = RoutePolicy {
                tour: Some(tour.clone()),
            };
            assert_eq!(policy.choose(&body, invalid, 1, false), None);
            assert!(policy.tour.is_none());
        }
    }
    #[test]
    fn unchanged_or_discontinuous_frames_do_not_advance_the_cache() {
        let ranks = &LANES[3];
        let body = aligned(ranks, 123, 200);
        let tour = Tour::new(&body, ranks).unwrap();
        let food = tour.order[10];
        let seen = |b: &[usize]| Seen {
            occupied: blocked(b, false),
            len: b.len(),
            food,
        };
        let mut pilot = Pilot {
            last: Some(seen(&body)),
            body: body.clone(),
            route: RoutePolicy { tour: Some(tour) },
            ..Pilot::default()
        };
        let initial = pilot.route.clone();
        assert_eq!(pilot.observe(seen(&body), 1), 0);
        assert_eq!(pilot.observe(seen(&[3, 4, 5]), 1), -1);
        assert_eq!((pilot.steps, pilot.apples, pilot.rejected), (0, 0, 1));
        assert!(pilot.route == initial);
        assert!(Pilot::default().route.tour.is_none());
    }
    #[test]
    fn retaining_the_tail_after_a_pickup_requires_a_different_exit() {
        let body = vec![22, 23, 24, 3, 2];
        let food = 0;
        assert_eq!(choose_confirmed(&body, food, 1, true), Some(1));
        let mut policy = RoutePolicy::default();
        assert_eq!(policy.choose(&body, food, 1, false), Some(1));
        let p = policy.choose(&body, food, 1, true).unwrap();
        assert_ne!(p, 1);
        for grow in [true, false] {
            let mut old = body.clone();
            advance(&mut old, 1, grow);
            assert_eq!(escape_path(&old).is_none(), grow);
            let mut new = body.clone();
            advance(&mut new, p, grow);
            assert!(escape_path(&new).is_some());
        }
    }
}

#[cfg(test)]
mod ending_tests {
    use super::*;
    fn at_bend(head: usize, free: usize) -> (Body, Tour) {
        let ranks = &LANES[8];
        let mut order = [N; LAP];
        for (p, &rank) in ranks.iter().enumerate() {
            if p != 0 {
                order[rank as usize] = p;
            }
        }
        let offset = ranks[head] as usize;
        order.rotate_left(offset);
        let body: Body = (0..LAP - free).map(|d| order[(LAP - d) % LAP]).collect();
        let tour = Tour {
            order,
            slot: (ranks[0] as usize + LAP - offset) % LAP,
            spare: 0,
            goal: head,
            previous_len: body.len(),
            delayed: false,
        };
        assert!(tour.valid() && tour.matches(&body));
        (body, tour)
    }

    // Exhaust every remaining placement by replaying the real selector.
    // The test chooses the next target only after this one has been taken.
    fn finish(mut body: Body, mut plan: RoutePolicy, target: usize) -> usize {
        for tick in 1..=LAP {
            let p = plan.choose(&body, target, tick, tick == 1).unwrap();
            assert!(distance(p, body[0]) == 1 && !body.contains(&p));
            advance(&mut body, p, tick == 1);
            if p == target {
                if body.len() == LAP {
                    return 1;
                }
                let occupied = blocked(&body, false);
                return (0..N)
                    .filter(|&p| !occupied[p])
                    .map(|next| finish(body.clone(), plan.clone(), next))
                    .sum();
            }
        }
        panic!("no progress in a full lap")
    }

    #[test]
    fn alternate_bend_covers_all_remaining_placements() {
        for (head, free, target, count) in [(63, 3, 22, 6), (42, 3, 1, 6), (84, 4, 22, 24)] {
            let (body, tour) = at_bend(head, free);
            let mut candidate = tour.clone();
            let mut budget = Tour::END_BUDGET;
            assert!(candidate.reserve_end(free, target, &mut budget));
            assert!(candidate != tour && candidate.valid() && candidate.matches(&body));
            assert_eq!(
                finish(body, RoutePolicy { tour: Some(tour) }, target),
                count
            );
        }
    }

    #[test]
    fn immediate_growth_does_not_arm_the_delayed_rule() {
        let (body, mut tour) = at_bend(63, 3);
        tour.previous_len = body.len() - 1;
        let slot = tour.slot;
        assert!(tour.decide(&body, 22, 1).is_some());
        assert!(!tour.delayed);
        assert_eq!((tour.slot, tour.spare), (slot, 0));
    }

    #[test]
    fn exhausted_budget_and_outside_endgame_leave_order_untouched() {
        let (_, mut tour) = at_bend(84, 4);
        let prior = tour.clone();
        let mut budget = 1;
        assert!(!tour.reserve_end(4, 22, &mut budget));
        assert_eq!(budget, 0);
        budget = Tour::END_BUDGET;
        for free in [0, 1, 2, 5, 170] {
            assert!(!tour.reserve_end(free, 22, &mut budget));
        }
        assert!(tour == prior);
    }
}
