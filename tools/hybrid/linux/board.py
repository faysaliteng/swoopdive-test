#!/usr/bin/env python3
"""A local moving board for the private Xvfb check. The controller receives
only the window identity and public bounds during a run. Totals come later."""
import json
import os
import select
import sys
import time

from Xlib import X, XK, display, Xatom

assert os.environ.get("SWOOPDIVE_LAB") == "private-xvfb"
conn = display.Display()
screen = conn.screen()
root = screen.root
assert not root.query_tree().children, "Start a dedicated empty Xvfb display"
X0, Y0, W, H = 80, 65, 320, 180
clock = time.monotonic
mask = (X.KeyPressMask | X.KeyReleaseMask | X.ButtonPressMask |
        X.ButtonReleaseMask | X.PointerMotionMask)


def send(**fields):
    print(json.dumps(fields, separators=(",", ":")), flush=True)


def window(x, y, w, h):
    a = root.create_window(x, y, w, h, 0, screen.root_depth, X.InputOutput,
                           X.CopyFromParent, background_pixel=0x101827, event_mask=mask)
    a.set_wm_name("SwoopDive practice")
    a.set_wm_class("swoop", "Practice")
    a.change_property(conn.intern_atom("_NET_WM_PID"), Xatom.CARDINAL, 32, [os.getpid()])
    return a


board = window(X0, Y0, W, H)
other = window(505, 40, 100, 100)
cover = window(X0 + 1, Y0 + 1, 25, 30)
draw = board.create_pixmap(W, H, screen.root_depth)
gc = draw.create_gc(foreground=0x101827)
board.map()
other.map()
board.set_input_focus(X.RevertToParent, X.CurrentTime)
conn.sync()
assert conn.get_input_focus().focus.id == board.id
mode = "still"
totals = {}
held = {}
direction = 0


def reset(name):
    global mode, totals, held, direction, x, y, px, py, vx, vy, frames, rng, due
    global shown, prev, interval, hits, attempts
    assert not held, "a key leaked between trials"
    mode = name
    totals = dict(press=0, release=0, moves=0, taps=0, ups=0, elsewhere=0,
                  correct=0, hidden=0, nonlocal_input=0, pairs=[], duplicates=0)
    held = {}
    direction = frames = hits = attempts = 0
    x, y, vx, vy = 63., 18., 175., 132.
    px, py = 164., (163. if name == "catch-x" else 140.)
    rng = 17389
    prev, interval = clock(), 1 / 60
    due = prev
    shown = True



def render():
    global px, py, x, y, vx, vy, shown, prev, due, frames, attempts, hits, rng
    current = clock()
    dt = min(current - prev, .08)
    prev, due = current, current + interval
    frames += 1
    if mode != "still":
        x, y = x + vx * dt, y + vy * dt
        if frames % 43 == 7:
            rng = (rng * 1664525 + 1013904223) & 0xFFFFFFFF
            vx = (-1 if rng & 1 else 1) * (140 + (rng >> 8) % 115)
        if x < 12 or x > 308:
            vx, x = -vx, min(308, max(12, x))
        if mode == "catch-x":
            px = min(W - 19, max(19, px + direction * 360 * dt))
            if y >= 154:
                attempts += 1
                hits += int(abs(x - px) <= 23)
                y = 12.
                vy = 145 + attempts % 3 * 20
                x = 25. + (91 * attempts % 260)
        elif y < 14 or y > 166:
            vy, y = -vy, min(166, max(14, y))
    shown = not (mode == "follow" and 102 <= frames % 128 < 111)
    gc.change(foreground=0x101827)
    draw.fill_rectangle(gc, 0, 0, W, H)
    if shown:
        gc.change(foreground=0xFFB822)
        draw.fill_arc(gc, round(x) - 7, round(y) - 7, 14, 14, 0, 360 * 64)
    gc.change(foreground=0x1BD9FE)
    if mode == "catch-x":
        draw.fill_rectangle(gc, round(px) - 18, round(py) - 3, 37, 7)
    else:
        draw.fill_rectangle(gc, round(px) - 2, round(py) - 2, 5, 5)
    board.copy_area(gc, draw, 0, 0, W, H, 0, 0)
    conn.flush()


def pump():
    global direction, px, py
    while conn.pending_events():
        event = conn.next_event()
        if event.type not in (X.KeyPress, X.KeyRelease, X.ButtonPress, X.ButtonRelease, X.MotionNotify):
            continue
        if not event.send_event:
            totals["nonlocal_input"] += 1
        if event.window.id != board.id:
            totals["elsewhere"] += 1
            continue
        if event.type == X.KeyPress:
            sym = conn.keycode_to_keysym(event.detail, 0)
            direction = {XK.XK_Left: -1, XK.XK_Right: 1}.get(sym, 0)
            totals["press"] += 1
            totals["duplicates"] += int(event.detail in held)
            held[event.detail] = clock()
        elif event.type == X.KeyRelease:
            direction = 0
            totals["release"] += 1
            if event.detail in held:
                totals["pairs"].append(round(1000 * (clock() - held.pop(event.detail)), 3))
        elif event.type == X.MotionNotify:
            px, py = event.event_x, event.event_y
            totals["moves"] += 1
            totals["hidden"] += int(not shown)
            totals["correct"] += int(shown and (x - px) ** 2 + (y - py) ** 2 <= 49)
        elif event.type == X.ButtonPress:
            totals["taps"] += 1
        else:
            totals["ups"] += 1


reset("still")
render()
conn.sync()
send(pid=os.getpid(), window=board.id, area=[X0, Y0, X0 + W - 1, Y0 + H - 1])
while True:
    pump()
    if mode != "still" and clock() >= due:
        render()
    ready, _, _ = select.select([sys.stdin, conn.fileno()], [], [],
                                None if mode == "still" else max(0, due - clock()))
    if sys.stdin not in ready:
        continue
    line = sys.stdin.readline().strip()
    if not line or line == "quit":
        break
    if line == "result":
        conn.sync()
        pump()
        send(**totals, held=len(held), frames=frames, catches=hits, chances=attempts)
        mode = "still"
        continue
    if line in ("still", "follow", "catch-x"):
        cover.unmap()
        board.configure(x=X0, y=Y0)
        board.set_wm_name("SwoopDive practice")
        board.set_input_focus(X.RevertToParent, X.CurrentTime)
        conn.sync()
        pump()
        reset(line)
        render()
    elif line == "switch":
        other.set_input_focus(X.RevertToParent, X.CurrentTime)
    elif line == "move":
        board.configure(x=X0 - 1)
    elif line == "cover":
        cover.map()
        cover.raise_window()
    elif line == "erase":
        gc.change(foreground=0x101827)
        board.fill_rectangle(gc, 0, 0, W, H)
    elif line == "title":
        board.set_wm_name("Different screen")
    else:
        raise ValueError("unexpected fixture command")
    conn.sync()
    pump()
    send(ok=True)
conn.close()
