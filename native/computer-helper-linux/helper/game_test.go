package main

import (
	"bytes"
	"testing"
	"time"
)

func TestPrivateGameDisplay(t *testing.T) {
	t.Setenv("DISPLAY", ":82.0")
	t.Setenv("XDG_SESSION_TYPE", "x11")
	t.Setenv("WAYLAND_DISPLAY", "")
	if !gameLocalSession() {
		t.Fatal("expected local X11 display")
	}
	for _, d := range []string{"", ":", "localhost:0", "127.0.0.1:99", ":a", ":1:", ":99.0.1", ":1\n", ":1.0x", "host:22"} {
		t.Setenv("DISPLAY", d)
		if gameLocalSession() {
			t.Fatalf("accepted display %q", d)
		}
	}
	t.Setenv("DISPLAY", ":82")
	for _, kind := range []string{"Wayland", "tty", "other"} {
		t.Setenv("XDG_SESSION_TYPE", kind)
		if gameLocalSession() {
			t.Fatalf("accepted session %q", kind)
		}
	}
	t.Setenv("XDG_SESSION_TYPE", "X11")
	t.Setenv("WAYLAND_DISPLAY", "wayland-0")
	if gameLocalSession() {
		t.Fatal("accepted compatibility display")
	}
}

func TestExplicitPracticeSelection(t *testing.T) {
	for _, s := range []string{"", "42", "42:0", "1:10", "-1:0", "33:1", " 42:33", "03:103", "4:4294967296", "2:4:5", "0:0", "2147483648:42", "game:click"} {
		if _, ok := gameSelection(s); ok {
			t.Fatalf("invalid practice window %q", s)
		}
	}
	pin, ok := gameSelection("2032:4194305")
	if !ok || pin != (gamePin{2032, 4194305}) {
		t.Fatal(pin)
	}
}

func TestGamePartRequiresVisibleWholePixels(t *testing.T) {
	q := func() D {
		return fromJSON(`{"game":true,"ask":[{"part":{"x":14,"y":83,"w":300,"h":176,"sampleW":300,"sampleH":176}}]}`)
	}
	if a := selectedGamePart(q()); a != (gamePart{Rect{14, 83, 300, 176}, 300, 176}) {
		t.Fatal(a)
	}
	for _, edit := range []func(D, D){
		func(r, p D) { r["game"] = false }, func(r, p D) { r["ask"] = []any{} }, func(r, p D) { r["mask"] = false },
		func(r, p D) { r["mask"] = []any{D{"x": 41}} }, func(r, p D) { p["x"] = "15" }, func(r, p D) { p["y"] = -1.0 },
		func(r, p D) { p["x"] = 0.1 }, func(r, p D) { p["extra"] = true }, func(r, p D) { p["sampleW"] = 301.0 },
		func(r, p D) { p["sampleH"] = 181.0 }, func(r, p D) { p["h"] = 12.0 }, func(r, p D) { p["sampleW"] = 9.0 },
		func(r, p D) { p["x"] = 32760.0 }, func(r, p D) { p["w"], p["h"] = 8000.0, 8000.0 },
	} {
		r := q()
		edit(r, obj(obj(list(r["ask"])[0])["part"]))
		func() {
			defer func() {
				if _, ok := recover().(*HelperError); !ok {
					t.Error("allowed malformed rectangle")
				}
			}()
			selectedGamePart(r)
		}()
	}
}

func TestNonOverlappingVisiblePracticeSurface(t *testing.T) {
	p := Pane{ID: 52, Box: Rect{10, 10, 300, 200}, Seen: true}
	r := Rect{25, 25, 100, 100}
	other := Pane{ID: 42, Box: Rect{53, 53, 1, 1}, Seen: true}
	if !gameClear([]Pane{other, p}, 52, r) || gameClear([]Pane{p, other}, 52, r) || gameClear([]Pane{p}, 2, r) || gameClear([]Pane{p}, 52, Rect{9, 9, 40, 40}) {
		t.Fatal("stacking order or viewport")
	}
	other.Hollow = true
	if gameClear([]Pane{p, other}, 52, r) {
		t.Fatal("input overlay")
	}
	p.Seen = false
	if gameClear([]Pane{p}, 52, r) {
		t.Fatal("invisible")
	}
}

func TestGameLeaseOneDecisionOnly(t *testing.T) {
	stamp := time.Now()
	pin := gamePin{312, 42}
	g := gameSession{view: gameSurface{gamePin: pin}, frame: 93, tag: "first", sampled: stamp}
	if !g.valid(pin, "first", 93, stamp.Add(120*time.Millisecond)) || g.valid(pin, "first", 93, stamp.Add(121*time.Millisecond)) ||
		g.valid(pin, "first", 92, stamp) || g.valid(pin, "next", 93, stamp) || g.valid(gamePin{311, 42}, "first", 93, stamp) ||
		g.valid(gamePin{312, 88}, "first", 93, stamp) || g.valid(pin, "first", 93, stamp.Add(-time.Millisecond)) {
		t.Fatal("expired or mismatched lease")
	}
	g.spent = true
	if g.valid(pin, "first", 93, stamp) {
		t.Fatal("replay")
	}
}

func TestGameBGRASamplingAndIndependentRows(t *testing.T) {
	p := gamePart{Rect{3, 7, 641, 367}, 320, 180}
	src := make([]byte, p.box.W*p.box.H*4)
	for y := 0; y < p.box.H; y++ {
		for x := 0; x < p.box.W; x++ {
			i := 4 * (y*p.box.W + x)
			src[i], src[i+1], src[i+2] = byte(x), byte(y/24), byte(x+31)
		}
	}
	rgb := p.rgb(src)
	for i := 0; i < len(rgb)/3; i++ {
		x, y := int((float64(i%320)+.5)*641/320), int((float64(i/320)+.5)*367/180)
		if rgb[i*3] != byte(x+31) || rgb[i*3+1] != byte(y/24) || rgb[i*3+2] != byte(x) {
			t.Fatalf("wrong sample %d", i)
		}
	}
	b := p.rowPack(rgb)
	out := []byte{}
	stride := 3 * p.cols
	for len(b) > 0 {
		n, repeat := 3*(int(b[0]&127)+1), b[0] >= 128
		b = b[1:]
		if n > stride-len(out)%stride {
			t.Fatal("crossed row")
		}
		if repeat {
			j := len(out) - stride
			out = append(out, out[j:j+n]...)
		} else {
			out = append(out, b[:n]...)
			b = b[n:]
		}
	}
	if !bytes.Equal(out, rgb) {
		t.Fatal("row mismatch")
	}
	for k := range rgb {
		rgb[k] = byte(k / stride)
	}
	if p.rowPack(rgb) != nil {
		t.Fatal("incompressible image grew")
	}
}

func TestPracticeTargetRefreshUsesTheOriginalPhysicalSamples(t *testing.T) {
	for _, p := range []gamePart{
		{Rect{80, 65, 320, 180}, 320, 180}, {Rect{151, 77, 1023, 643}, 285, 179},
		{Rect{1, 2, 121, 103}, 121, 103}, {Rect{75, 86, 17, 11}, 10, 10},
	} {
		raw := make([]byte, p.box.W*p.box.H*4)
		for i := range raw {
			raw[i] = byte((i*71 + i/9) % 257)
		}
		seen := p.signatures(p.rgb(raw))
		for _, pt := range [][2]int{{0, 0}, {p.box.W - 1, 0}, {p.box.W - 1, p.box.H - 1}, {0, p.box.H - 1}, {p.box.W / 2, p.box.H / 2}, {p.box.W * 6 / 10, p.box.H * 6 / 10}} {
			q := p.near(p.box.X+pt[0], p.box.Y+pt[1])
			b := q.box
			if b.X < 0 || b.Y < 0 || b.R() > p.box.W || b.B() > p.box.H || b.W <= 0 || b.H <= 0 {
				t.Fatal(p, pt, q)
			}
			patch := make([]byte, b.W*b.H*4)
			for y := 0; y < b.H; y++ {
				k := ((y+b.Y)*p.box.W + b.X) * 4
				copy(patch[y*b.W*4:(y+1)*b.W*4], raw[k:k+b.W*4])
			}
			if !p.samePatch(q, patch, seen) {
				t.Fatal("stable patch refused", p, pt, q)
			}
			if p.samePatch(q, patch[1:], seen) {
				t.Fatal("short refresh")
			}
			patch[3] ^= 0xff
			if !p.samePatch(q, patch, seen) {
				t.Fatal("unused alpha should be ignored")
			}
			for _, i := range []int{0, 1, 2, len(patch) - 4, len(patch) - 2} {
				patch[i] ^= 0x40
				if p.samePatch(q, patch, seen) {
					t.Fatal("changed sample was admitted", p, pt, i)
				}
				patch[i] ^= 0x40
			}
		}
	}
}
