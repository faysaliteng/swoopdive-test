package main

// Each selected image is reduced to 100 short-lived tile fingerprints.
// Immediately before a pointer event, re-read only the tiles near the
// requested endpoint. A changed patch retires this sample without moving,
// clicking or retrying. No frame history or desktop screenshot is retained.
import (
	"hash/maphash"
)

type gameTiles [100]uint64

var gameSeed = maphash.MakeSeed()

func (p gamePart) tileRect(tile int) Rect {
	i, j := tile%10, tile/10
	x, y := i*p.cols/10, j*p.rows/10
	return Rect{x, y, (i+1)*p.cols/10 - x, (j+1)*p.rows/10 - y}
}

func (p gamePart) signatures(rgb []byte) gameTiles {
	var tiles gameTiles
	var h maphash.Hash
	h.SetSeed(gameSeed)
	for i := range tiles {
		r := p.tileRect(i)
		for y := r.Y; y < r.B(); y++ {
			off := 3 * (p.cols*y + r.X)
			h.Write(rgb[off : off+3*r.W])
		}
		tiles[i] = h.Sum64()
		h.Reset()
	}
	return tiles
}

// The original capture uses nearest-neighbor samples at the centers of
// the cells. A cropped re-read has to sample exactly those same positions,
// even when the physical extent isn't a multiple of the grid size.
func sampleSite(i, pixels, cells int) int {
	return (2*i + 1) * pixels / (2 * cells)
}

type patchCheck struct {
	box, tiles Rect
}

func (p gamePart) near(x, y int) patchCheck {
	i := (x - p.box.X) * 10 / p.box.W
	j := (y - p.box.Y) * 10 / p.box.H
	left, top := max(0, i-1), max(0, j-1)
	right, bottom := min(9, i+1), min(9, j+1)
	first, last := p.tileRect(10*top+left), p.tileRect(10*bottom+right)
	x0, y0 := sampleSite(first.X, p.box.W, p.cols), sampleSite(first.Y, p.box.H, p.rows)
	x1, y1 := sampleSite(last.R()-1, p.box.W, p.cols), sampleSite(last.B()-1, p.box.H, p.rows)
	return patchCheck{
		Rect{x0, y0, x1 - x0 + 1, y1 - y0 + 1},
		Rect{left, top, right - left + 1, bottom - top + 1},
	}
}

func (p gamePart) samePatch(check patchCheck, raw []byte, prior gameTiles) bool {
	box := check.box
	if len(raw) != box.W*box.H*4 {
		return false
	}
	var row [32 * 3]byte
	defer clear(row[:])
	var h maphash.Hash
	h.SetSeed(gameSeed)
	for j := check.tiles.Y; j < check.tiles.B(); j++ {
		for i := check.tiles.X; i < check.tiles.R(); i++ {
			idx := 10*j + i
			r := p.tileRect(idx)
			for y := r.Y; y < r.B(); y++ {
				base := (sampleSite(y, p.box.H, p.rows) - box.Y) * box.W
				for x := r.X; x < r.R(); x++ {
					k := 4 * (base + sampleSite(x, p.box.W, p.cols) - box.X)
					n := 3 * (x - r.X)
					row[n], row[n+1], row[n+2] = raw[k+2], raw[k+1], raw[k]
				}
				h.Write(row[:3*r.W])
			}
			if h.Sum64() != prior[idx] {
				return false
			}
			h.Reset()
		}
	}
	return true
}

func (s *Screen) checkPatch(v gameSurface, tiles gameTiles, x, y int) bool {
	check := v.near(x, y)
	r := check.box
	p := v.box
	// A single request for the local patch. Keep the final gap until the
	// send short. A redraw after this check can still race the event.
	response, err := s.x.Call(rq(73, 2).u32(v.id).
		u16(p.X-v.client.X+r.X, p.Y-v.client.Y+r.Y, r.W, r.H).u32(0xffffffff))
	defer clear(response)
	if err != nil || len(response) != 32+r.W*r.H*4 {
		fail("game_capture", "cannot refresh the selected target")
	}
	return v.samePatch(check, response[32:], tiles)
}
