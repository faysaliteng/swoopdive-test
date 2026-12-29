package main

// Only a single selected, visible client can supply the image. No image
// obtained from the root window, and no global pointer or keyboard events.
import (
	"encoding/base64"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Opting into games does not enable a remote display, Wayland's X11
// compatibility server, or a separately configured desktop session.
var localGameDisplay = regexp.MustCompile(`^:[0-9]+(\.[0-9]+)?$`)

func gameLocalSession() bool {
	name := os.Getenv("XDG_SESSION_TYPE")
	return (name == "" || strings.EqualFold(name, "x11")) && sessionKind() == "x11" &&
		localGameDisplay.MatchString(os.Getenv("DISPLAY"))
}

type gamePin struct {
	pid int
	id  uint32
}

func gameSelection(text string) (gamePin, bool) {
	parts := strings.Split(text, ":")
	if len(parts) != 2 {
		return gamePin{}, false
	}
	p, err := strconv.ParseUint(parts[0], 10, 31)
	w, bad := strconv.ParseUint(parts[1], 10, 32)
	if err != nil || bad != nil || w <= 1 || p <= 1 || strconv.FormatUint(p, 10) != parts[0] || strconv.FormatUint(w, 10) != parts[1] {
		return gamePin{}, false
	}
	return gamePin{int(p), uint32(w)}, true
}

type gamePart struct {
	box        Rect
	cols, rows int
}

func gameNumber(q D, k string, lo, hi int) int {
	x, ok := q[k].(float64)
	if !ok || x < float64(lo) || x > float64(hi) || float64(int(x)) != x {
		fail("game_number", "expected a bounded integer")
	}
	return int(x)
}

func selectedGamePart(q D) gamePart {
	a := list(q["ask"])
	if !yes(q, "game") || len(a) != 1 || len(obj(a[0])) != 1 {
		fail("game_request", "expected one game rectangle")
	}
	p := obj(obj(a[0])["part"])
	rect := Rect{gameNumber(p, "x", 0, 32767), gameNumber(p, "y", 0, 32767), gameNumber(p, "w", 10, 8192), gameNumber(p, "h", 10, 8192)}
	if len(p) != 6 || rect.W*rect.H > 4096*2304 || rect.R() > 32768 || rect.B() > 32768 {
		fail("game_rectangle", "game area too large")
	}
	if mask, ok := q["mask"]; ok {
		// No weak parsing of unknown or fractional protected rectangles.
		if l, ok := mask.([]any); !ok || len(l) > 0 {
			fail("game_private", "protected areas are present")
		}
	}
	return gamePart{rect, gameNumber(p, "sampleW", 10, min(320, rect.W)), gameNumber(p, "sampleH", 10, min(180, rect.H))}
}

func gameClear(panes []Pane, top uint32, box Rect) bool {
	for i := len(panes) - 1; i >= 0; i-- {
		p := panes[i]
		if p.ID == top {
			return p.Seen && !p.Hollow && !p.Override && box.Cut(p.Box) == box
		}
		if p.Seen && p.Box.Hits(box) {
			return false
		}
	}
	return false
}

// A practice client is one fixed title and one native drawing surface.
// The operating system's answer about its owner takes priority over hints
// published by an application. Reject editable controls and child windows.
type gameSurface struct {
	gamePin
	gamePart
	client       Rect
	top          uint32
	title, class string
}

func (s *Screen) gameSurface(pin gamePin, part gamePart) gameSurface {
	x := s.x
	f, ok := s.focusWindow()
	blocked := func() bool {
		s.ownMu.Lock()
		defer s.ownMu.Unlock()
		return s.own[pin.id] || s.menuOpen()
	}()
	if !gameLocalSession() || !ok || f != pin.id || s.activeID() != pin.id || x.Root == pin.id ||
		darkNow() != "" || s.askKeys() || blocked {
		fail("game_focus", "select an unobstructed foreground X11 practice window")
	}
	desc := s.describe([]uint32{pin.id})
	if len(desc) != 1 {
		fail("game_gone", "game window unavailable")
	}
	w := desc[0]
	if !proper(w) || w.Kind != "normal" || w.Hidden || w.For != 0 || w.Title == "" || w.Class == "" ||
		w.Pid != pin.pid || pin.pid == os.Getpid() || s.pidsOf([]uint32{pin.id})[0] != pin.pid || isAsker(procOf(pin.pid).file) {
		fail("game_owner", "the selected game window is no longer available")
	}
	a11y.Lock()
	ref := a11y.focus
	owner := a11y.pids[ref.bus]
	a11y.Unlock()
	if ref.path != "" && (owner == pin.pid || owner == 0) {
		fail("game_control", "a control may have focus")
	}
	b, err := x.Call(rq(15, 0).u32(pin.id))
	if err != nil || le.Uint16(b[16:]) != 0 {
		fail("game_child", "use a window with one game surface only")
	}
	top := s.topOf(pin.id)
	geom, bad := x.Call(rq(14, 0).u32(pin.id))
	if bad != nil || (geom[1] != 24 && geom[1] != 32) || x.bpp[geom[1]] != 32 ||
		part.box.Cut(w.Client) != part.box || part.box.Cut(Rect{0, 0, x.W, x.H}) != part.box ||
		!gameClear(s.panes(), top, part.box) {
		fail("game_covered", "choose a visible game area inside the selected window")
	}
	return gameSurface{pin, part, w.Client, top, w.Title, w.Class}
}

// Capture and dispatch are stamped independently of the caller's wall clock.
// A second identity check protects the interval in which the image is copied.
func (s *Screen) gamePixels(view gameSurface) ([]byte, time.Time) {
	p := view.box
	shot := s.x.NewShot(p.W, p.H)
	defer shot.Free()
	defer clear(shot.Px)
	stamp := time.Now()
	if shot.Take(view.id, p.X-view.client.X, p.Y-view.client.Y, p.W, p.H) != nil {
		fail("game_capture", "cannot read this area")
	}
	if s.gameSurface(view.gamePin, view.gamePart) != view {
		fail("game_changed", "the game moved during capture")
	}
	return view.gamePart.rgb(shot.Px), stamp
}

func (p gamePart) rgb(raw []byte) []byte {
	rgb := make([]byte, p.rows*p.cols*3)
	k := 0
	for r := 0; r < p.rows; r++ {
		off := ((2*r + 1) * p.box.H / (2 * p.rows)) * p.box.W
		for c := 0; c < p.cols; c++ {
			i := 4 * (off + (2*c+1)*p.box.W/(2*p.cols))
			rgb[k], rgb[k+1], rgb[k+2] = raw[i+2], raw[i+1], raw[i]
			k += 3
		}
	}
	return rgb
}

func (p gamePart) wire(rgb []byte, compact bool) D {
	a := p.box
	d := D{"x": a.X, "y": a.Y, "w": a.W, "h": a.H, "sampleW": p.cols, "sampleH": p.rows}
	if compact {
		if rows := p.rowPack(rgb); rows != nil {
			d["rgbRows"] = base64.StdEncoding.EncodeToString(rows)
			clear(rows)
			return d
		}
	}
	d["rgb"] = base64.StdEncoding.EncodeToString(rgb)
	return d
}

// Same independent row packets as the Mac and Windows helpers.
func (p gamePart) rowPack(rgb []byte) []byte {
	stride := p.cols * 3
	same := func(i int) bool {
		return i >= stride && rgb[i] == rgb[i-stride] && rgb[i+1] == rgb[i+1-stride] && rgb[i+2] == rgb[i+2-stride]
	}
	limit := len(rgb) * 7 / 8
	buf := make([]byte, 0, limit+385)
	for row, i := 1, 0; row <= p.rows; row++ {
		end := row * stride
		for i < end {
			repeat := same(i)
			j := i + 3
			for j < min(end, i+384) && same(j) == repeat {
				j += 3
			}
			n := byte((j-i)/3 - 1)
			if repeat {
				buf = append(buf, n|128)
			} else {
				buf = append(buf, n)
				buf = append(buf, rgb[i:j]...)
			}
			if len(buf) >= limit {
				clear(buf)
				return nil
			}
			i = j
		}
		if row == 12 && len(buf) > end*19/20 {
			clear(buf)
			return nil
		}
	}
	return buf
}
