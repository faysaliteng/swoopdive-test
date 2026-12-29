package main

import (
	"os"
	"strconv"
	"sync"
	"time"
)

// Each sample authorizes one new movement. Releases are independent of
// focus and can only reach the client that received the corresponding down.
// XSendEvent with an empty event mask addresses the owner of the explicit
// window. Never fall back to XTEST or warp the desktop pointer here.
const gameAge = 120 * time.Millisecond
const gameHold = 150 * time.Millisecond
const gamePeriod = time.Second / 60

type gameSession struct {
	sync.Mutex
	view    gameSurface
	tag     string
	frame   int
	sampled time.Time
	spent   bool
	code    byte
	key     string
	timer   *time.Timer
	lost    bool
	tiles   gameTiles
}

func (s *Screen) gameEvent(v gameSurface, kind, detail byte, x, y int) bool {
	// Freeing an XID and creating another client with it must not
	// redirect a delayed release to a different process.
	if v.id <= 1 || v.id == s.x.Root || s.x.dead() || v.pid <= 1 ||
		((kind == 3 || kind == 5) && s.pidsOf([]uint32{v.id})[0] != v.pid) {
		return false
	}
	state := 0
	if kind == 5 {
		state = 1 << 8
	}
	event := (&xb{[]byte{kind, detail, 0, 0}}).u32(uint32(ms()), s.x.Root, v.id, 0).
		u16(x, y, x-v.client.X, y-v.client.Y, state).u8(1, 0)
	return s.x.Try(rq(25, 0).u32(v.id, 0).raw(event.b)) == nil
}

func (s *Screen) gameKeyUp() {
	g := &s.game
	if g.timer != nil {
		g.timer.Stop()
		g.timer = nil
	}
	if g.code != 0 {
		if !s.gameEvent(g.view, 3, g.code, g.view.box.X, g.view.box.Y) {
			g.lost = true
		}
		g.code = 0
		g.key = ""
	}
}

func (s *Screen) gameDrop() {
	g := &s.game
	g.Lock()
	defer g.Unlock()
	s.gameKeyUp()
	g.tag = ""
	g.view = gameSurface{}
	g.tiles = gameTiles{}
	g.spent = true
}

// Never wait for the next command in order to release a held key. The
// timer does not share the main request lock or the capture buffer.
func (s *Screen) gameWatch() {
	g := &s.game
	if g.timer != nil {
		g.timer.Stop()
		g.timer = nil
	}
	if g.code == 0 {
		return
	}
	frame, code := g.frame, g.code
	g.timer = time.AfterFunc(time.Until(g.sampled.Add(gameHold)), func() {
		g.Lock()
		defer g.Unlock()
		if g.frame == frame && g.code == code {
			s.gameKeyUp()
			g.tag = ""
			g.spent = true
		}
	})
}

func (s *Screen) gameRelease(key string, off bool) D {
	g := &s.game
	g.Lock()
	defer g.Unlock()
	if !off && (key == "" || (g.code != 0 && g.key != key)) {
		fail("game_key", "wrong release key")
	}
	s.gameKeyUp()
	if off {
		g.tag = ""
		g.view = gameSurface{}
		g.tiles = gameTiles{}
		g.spent = true
	}
	if g.lost {
		g.lost = false
		fail("release_failed", "the practice window could not confirm release")
	}
	return D{"ok": true}
}

func (s *Screen) gameRead(pin gamePin, r D) D {
	g := &s.game
	part := selectedGamePart(r)
	after := gameNumber(r, "after", -1, 1<<31-1)
	tag, _ := r["gameWindow"].(string)
	if after == -1 {
		if _, ok := r["gameWindow"]; ok {
			fail("game_start", "unexpected previous game window")
		}
		s.gameRelease("", true)
		reactEnd("local game control began")
	} else {
		g.Lock()
		good := g.tag != "" && g.tag == tag && g.frame == after && g.view.gamePart == part && g.view.gamePin == pin
		prior := g.sampled
		g.Unlock()
		if !good {
			fail("game_sequence", "renew the selected game view")
		}
		if wait := time.Until(prior.Add(gamePeriod)); wait > 0 {
			time.Sleep(wait)
		}
	}
	view := s.gameSurface(pin, part)
	if after != -1 {
		g.Lock()
		changed := g.view != view || g.tag != tag
		g.Unlock()
		if changed {
			fail("game_changed", "game selection changed")
		}
	}
	pixels, stamp := s.gamePixels(view)
	defer clear(pixels)
	tiles := part.signatures(pixels)
	packet := part.wire(pixels, num(r, "rowPack", 0) == 1)
	g.Lock()
	defer g.Unlock()
	if g.lost || after != -1 && (g.tag != tag || g.frame != after || g.code != 0 && time.Since(g.sampled) > gameHold) || time.Since(stamp) > gameAge {
		fail("game_stale", "game view or hold expired")
	}
	g.frame++
	if after == -1 {
		g.tag = "x11-" + strconv.FormatInt(time.Now().UnixNano(), 36) + "-" + strconv.Itoa(g.frame)
	}
	g.sampled, g.view, g.spent, g.tiles = stamp, view, false, tiles
	s.gameWatch()
	return D{"ok": true, "gameWindow": g.tag, "frame": g.frame, "at": stamp.UnixMilli(), "saw": []D{packet}}
}

func (g *gameSession) valid(pin gamePin, tag string, frame int, now time.Time) bool {
	age := now.Sub(g.sampled)
	return g.tag != "" && g.tag == tag && !g.spent && !g.lost && g.frame == frame && g.view.gamePin == pin && age >= 0 && age <= gameAge
}

func (s *Screen) gameAct(pin gamePin, r D) D {
	g := &s.game
	frame := gameNumber(r, "gameFrame", 1, 1<<31-1)
	tag, _ := r["gameWindow"].(string)
	g.Lock()
	good := g.valid(pin, tag, frame, time.Now())
	v, tiles := g.view, g.tiles
	g.Unlock()
	if !good || !yes(r, "game") {
		fail("game_stale", "game observation expired or already used")
	}

	kind, key := str(r, "do"), str(r, "key")
	var code byte
	x, y := v.box.X, v.box.Y
	switch kind {
	case "keydown":
		switch key {
		case "left", "right", "up", "down", "space":
			mods, c := s.combo(key)
			if len(mods) != 0 || c == 0 {
				fail("game_key", "an unmodified game key is required")
			}
			code = c
		default:
			fail("game_key", "only arrow keys and space are available")
		}
	case "move", "click":
		x = gameNumber(r, "x", x, v.box.R()-1)
		y = gameNumber(r, "y", y, v.box.B()-1)
		if kind == "click" {
			words, _ := r["never"].(string)
			if words == "" || isNever(neverOf(words), v.title+" "+s.nameAt(x, y)) {
				fail("game_private", "this target is protected")
			}
		}
	default:
		fail("game_input", "unknown game input")
	}
	if s.gameSurface(pin, v.gamePart) != v {
		fail("game_changed", "game window changed before input")
	}
	changed := (kind == "move" || kind == "click") && !s.checkPatch(v, tiles, x, y)
	// Patch readback is a server round trip. A protected prompt or
	// focus change during it still vetoes delivery. Releases stay possible.
	if s.askKeys() || (kind != "keydown" && s.askAt(x, y)) {
		fail("system_asks", asksWhy)
	}
	focus, focused := s.focusWindow()
	if !focused || focus != v.id || s.activeID() != v.id || darkNow() != "" ||
		s.pidsOf([]uint32{v.id})[0] != v.pid {
		fail("game_focus", "the game window lost focus or changed owner")
	}
	g.Lock()
	defer g.Unlock()
	if !g.valid(pin, tag, frame, time.Now()) || g.code != 0 || pending.Load() != 0 {
		fail("game_stale", "input canceled or superseded")
	}
	if changed {
		g.spent = true
		return D{"ok": false, "code": "newer_game_frame", "delivered": false,
			"superseded": frame, "gameWindow": tag, "error": "the target changed before dispatch"}
	}
	// Use the original local monotonic stamp on both sides of the
	// synchronous X server request, including IPC time since readback.
	dispatch := time.Since(g.sampled)
	if dispatch < 0 || dispatch > gameAge {
		fail("game_stale", "the game frame expired before input")
	}
	g.spent = true
	switch kind {
	case "keydown":
		g.code, g.key = code, key
		good = s.gameEvent(v, 2, code, x, y)
		s.gameWatch()
	case "move":
		good = s.gameEvent(v, 6, 0, x, y)
	case "click":
		good = s.gameEvent(v, 4, 1, x, y)
		if !s.gameEvent(v, 5, 1, x, y) {
			g.lost = true
			fail("release_failed", "click release failed")
		}
	}
	if !good {
		fail("game_delivery", "the X server refused the input")
	}
	return D{"ok": true, "sampleToDispatchMs": float64(dispatch) / float64(time.Millisecond),
		"sampleToAckMs": float64(time.Since(g.sampled)) / float64(time.Millisecond)}
}

func (s *Screen) gameRequest(cmd string, r D) (answer D) {
	defer func() {
		if answer == nil {
			s.gameDrop()
		}
	}()
	if cmd == "hand" {
		switch str(r, "do") {
		case "off":
			return s.gameRelease("", true)
		case "keyup":
			return s.gameRelease(str(r, "key"), false)
		}
	}
	pin, ok := gameSelection(os.Getenv("SWOOPDIVE_X11_GAME"))
	if !ok || !gameLocalSession() || gameNumber(r, "pid", 2, 1<<31-1) != pin.pid {
		fail("game_unavailable", "choose one local X11 practice game first")
	}
	if cmd == "eyes" {
		return s.gameRead(pin, r)
	}
	return s.gameAct(pin, r)
}
