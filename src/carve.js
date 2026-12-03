import {compactness, polygonArea} from "./polygon.js";
import {openEdges} from "./triangulate.js";

// How lopsided a split may be before it stops counting as a split at all: below this the
// smaller piece is a sliver and the larger is very nearly the whole shape.
const MIN_BALANCE = 0.4;

// How fat a piece has to be to stand on its own, by the isoperimetric measure: 1 for a circle,
// about 0.6 for an equilateral triangle, and towards 0 as it becomes a splinter.
const MIN_FAT = 0.12;

// How much of the shape the parallel pair has to be: the shorter of the two against the longer
// of the other two. At one the parallel sides must both be at least as long as either side
// joining them.
const DOMINANT = 1;

// How far from parallel two sides may be and still read as a trapezoid's pair.
const PARALLEL = (12 * Math.PI) / 180;

function side(a, b, p) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

function crosses(a, b, c, d) {
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function inside(polygon, [px, py]) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// A piece may only be taken off along a chord that stays inside the shape and crosses no edge,
// so what is left behind is still one shape with the outline it had.
function usable(points, i, j) {
  const n = points.length;
  if ((i + 1) % n === j || (j + 1) % n === i) return true;
  const a = points[i];
  const b = points[j];
  for (let k = 0; k < n; k++) {
    const l = (k + 1) % n;
    if (k === i || k === j || l === i || l === j) continue;
    if (crosses(a, b, points[k], points[l])) return false;
  }
  return inside(points, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
}

// Which way a ring is wound, so a corner can be told convex from reflex.
function winding(points) {
  let sum = 0;
  for (let i = 0, n = points.length; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    sum += x0 * y1 - x1 * y0;
  }
  return sum >= 0 ? 1 : -1;
}

function within(triangle, p) {
  const [a, b, c] = triangle;
  const d1 = side(a, b, p);
  const d2 = side(b, c, p);
  const d3 = side(c, a, p);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

// Whether a run of corners can be taken off as a piece.
//
// The chord being an internal diagonal is not enough. At a reflex corner the chord can run
// inside the shape while the piece it frees lies outside it — the ear is cut from the air
// beyond the outline. A cloth of fifteen corners came apart into pieces covering 264558
// square pixels where the shape itself held 257492, overlapping each other by 5166.
//
// So every corner being removed has to turn the same way the ring does, and no other corner
// may stand inside the piece.
function clippable(points, start, length, turn) {
  const n = points.length;
  const run = [...Array(length)].map((_, k) => points[(start + k) % n]);
  for (let k = 1; k < length - 1; k++) {
    const a = points[(start + k - 1) % n];
    const b = points[(start + k) % n];
    const c = points[(start + k + 1) % n];
    if (side(a, b, c) * turn <= 0) return false;
  }
  for (let i = 0; i < n; i++) {
    const at = (i - start + n) % n;
    if (at < length) continue;
    for (let k = 1; k < length - 1; k++) {
      if (within([run[0], run[k], run[k + 1]], points[i])) return false;
    }
  }
  return true;
}

function heading(a, b) {
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

// How near two sides come to being parallel, counting opposite directions as parallel.
function askew(a, b, c, d) {
  let turn = Math.abs(heading(a, b) - heading(c, d)) % Math.PI;
  if (turn > Math.PI / 2) turn = Math.PI - turn;
  return turn;
}

function convexRing(points) {
  let sign = 0;
  for (let i = 0, n = points.length; i < n; i++) {
    const turn = side(points[i], points[(i + 1) % n], points[(i + 2) % n]);
    if (Math.abs(turn) < 1e-9) continue;
    const next = turn > 0 ? 1 : -1;
    if (sign && next !== sign) return false;
    sign = next;
  }
  return true;
}

// A trapezoid is a convex quad whose two long sides run near enough to parallel.
//
// Being parallel is not enough on its own. A quad can have a pair dead parallel and still read
// as a wedge, because the pair is not what the shape is made of: one piece of hair came out
// with sides of 93, 89, 44 and 89, exactly parallel on the 93 and the 44, and the two sides
// doing the work were the 89s. Beside it a neck measured 17, 108, 17 and 87 — parallel on the
// 108 and the 87, with the other two barely there — and that one reads as a trapezoid at a
// glance. So the parallel pair has to be the longer sides, not just a pair that happens to
// line up.
function trapezoid(quad) {
  if (!convexRing(quad)) return null;
  const [a, b, c, d] = quad;
  const span = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const sides = [span(a, b), span(b, c), span(c, d), span(d, a)];
  const options = [
    {lean: askew(a, b, d, c), pair: [sides[0], sides[2]], rest: [sides[1], sides[3]]},
    {lean: askew(b, c, a, d), pair: [sides[1], sides[3]], rest: [sides[0], sides[2]]},
  ];
  let best = null;
  for (const option of options) {
    if (option.lean > PARALLEL) continue;
    if (Math.min(...option.pair) < Math.max(...option.rest) * DOMINANT) continue;
    if (best === null || option.lean < best) best = option.lean;
  }
  return best;
}

// How near two pieces come to being the same size: one when they match, towards nought as one
// of them dwindles. Null when either is degenerate.
function balance(parts) {
  const areas = parts.map((part) => polygonArea(part.points));
  if (areas.some((area) => !(area > 0))) return null;
  // Cutting parallel to a side guarantees a quad with a parallel pair, and guarantees nothing
  // about whether that pair is what the piece is made of. The same test the clipped pieces
  // have to pass applies here, or the construction quietly produces the wedges it was the
  // whole point of the test to keep out.
  if (!parts.every((part) => part.points.length < 4 || trapezoid(part.points) !== null)) return null;
  return Math.min(...areas) / Math.max(...areas);
}

// Where a line through `from` running parallel to `along` meets the segment a-b, or null when
// it misses it or grazes an end.
function meets(from, along, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const den = along[0] * dy - along[1] * dx;
  if (Math.abs(den) < 1e-9) return null;
  const t = (along[0] * (a[1] - from[1]) - along[1] * (a[0] - from[0])) / -den;
  if (!(t > 1e-6 && t < 1 - 1e-6)) return null;
  return [a[0] + dx * t, a[1] + dy * t];
}

// Splits a quad into a triangle and a trapezoid, or into two triangles when it cannot.
//
// A quad is not one of the shapes being drawn, so it never survives as a piece. Cutting it
// corner to corner gives two triangles and throws away the chance of a four-sided piece; a line
// through one corner parallel to a side it does not touch gives a triangle and a trapezoid
// instead, and that trapezoid is exactly parallel rather than near enough.
//
// Every corner is tried against both sides it does not touch, and the cut leaving the two
// pieces nearest the same size wins — a quad split into a sliver and almost the whole quad is
// two pieces in name only.
function splitQuad({points, cuts}, allow) {
  // A concave quad has exactly one diagonal inside it, and both of the cuts below assume
  // otherwise. Taken at face value they hand back pieces covering more ground than the quad
  // holds: one of 5560 square pixels came back as 12626, with a triangle lying wholly inside
  // its neighbour. So a concave quad is split from its reflex corner and nowhere else.
  if (!convexRing(points)) {
    // The reflex corner is the one that turns against the ring's own winding, and the only
    // diagonal inside a concave quad runs from it to the corner opposite.
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % 4];
      sum += x0 * y1 - x1 * y0;
    }
    const turn = sum >= 0 ? 1 : -1;
    let bend = -1;
    for (let i = 0; i < 4; i++) {
      if (side(points[(i + 3) % 4], points[i], points[(i + 1) % 4]) * turn < 0) bend = i;
    }
    if (bend < 0) bend = 0;
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => points[(bend + k) % 4]);
    const [ab, bc, cd, da] = [0, 1, 2, 3].map((k) => cuts[(bend + k) % 4]);
    return [
      {points: [a, b, c], cuts: [ab, bc, true]},
      {points: [a, c, d], cuts: [true, cd, da]},
    ];
  }
  let best = null;
  for (let i = 0; i < 4; i++) {
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => points[(i + k) % 4]);
    const [ab, bc, cd, da] = [0, 1, 2, 3].map((k) => cuts[(i + k) % 4]);

    // Through a, parallel to the far side cd, meeting bc.
    const onBC = meets(a, [d[0] - c[0], d[1] - c[1]], b, c);
    if (onBC) {
      const parts = [
        {points: [a, b, onBC], cuts: [ab, bc, true]},
        {points: [a, onBC, c, d], cuts: [true, bc, cd, da]},
      ];
      const evenness = balance(parts);
      if (evenness !== null && (!best || evenness > best.evenness)) best = {evenness, parts};
    }

    // Through a, parallel to the far side bc, meeting cd.
    const onCD = meets(a, [c[0] - b[0], c[1] - b[1]], c, d);
    if (onCD) {
      const parts = [
        {points: [a, onCD, d], cuts: [true, cd, da]},
        {points: [a, b, c, onCD], cuts: [ab, bc, cd, true]},
      ];
      const evenness = balance(parts);
      if (evenness !== null && (!best || evenness > best.evenness)) best = {evenness, parts};
    }
  }
  if (allow && best && best.evenness >= MIN_BALANCE) return best.parts;

  // Either the quad has no parallel cut through a corner, or the one it has would leave a
  // sliver beside something almost the whole quad — two pieces in name only. Both splits are
  // allowed, so the corner-to-corner one is taken instead, on whichever diagonal divides the
  // quad more evenly.
  const [a, b, c, d] = points;
  const [ab, bc, cd, da] = cuts;
  const across = [
    [
      {points: [a, b, c], cuts: [ab, bc, true]},
      {points: [a, c, d], cuts: [true, cd, da]},
    ],
    [
      {points: [b, c, d], cuts: [bc, cd, true]},
      {points: [b, d, a], cuts: [true, da, ab]},
    ],
  ];
  // Which diagonal, for the same reason the chord search above weighs shape: a thin quad has
  // two poor diagonals and one of them is much the better. Taken on evenness the hair quad
  // came apart into 0.13 and 0.21; taken on shape, into 0.30 and 0.49.
  let halves = null;
  for (const parts of across) {
    const evenness = balance(parts);
    if (evenness === null) continue;
    const fat = Math.min(...parts.map((part) => compactness(part.points)));
    if (!halves || fat > halves.fat) halves = {evenness, fat, parts};
  }
  if (allow && best && (!halves || best.evenness >= halves.evenness)) return best.parts;
  return halves ? halves.parts : across[0];
}

// Takes a shape apart into triangles and trapezoids, one piece at a time.
//
// At each step a single piece comes off the outline along one chord: a trapezoid where one can
// be freed, a triangle where none can. A trapezoid costs the shape two corners and a triangle
// one, so taking trapezoids wherever possible keeps the count of pieces down and the pieces
// four-sided.
//
// Four-sided pieces are the exception rather than the rule: at every step the shape draws for
// one, and mostly takes a triangle. A picture made entirely of trapezoids reads as a tiling
// rather than as a face broken into facets, and the occasional four-sided piece among the
// triangles is what gives it its variety. `trapezoids` is how often one is drawn for, and `random`
// makes that repeatable.
//
// Which one is taken is decided by size, and not by taking the biggest. The shape knows how
// many pieces it will end up as before it starts — a trapezoid costs two corners, and the four that
// are left split in two — so it knows what an even share of itself would be, and at every step
// it takes the piece nearest that share. Taking the biggest each time leaves the last pieces
// to share whatever is left, which is how a picture ends up with one slab and a crumb.
//
// A trapezoid is taken from four corners in a row and a triangle from three, so a piece is
// always bounded by the shape's own outline except along the one chord that freed it. Each
// piece comes back with that chord marked, so the gap opens there and nowhere else.
function clip(polygon, cuts, {random, trapezoids}) {
  let ring = polygon.map((point, i) => ({point, cut: cuts[i]}));
  const pieces = [];
  // Trapezoids take two corners each until four are left, and those four split in two.
  const share = polygonArea(polygon) / Math.max(1, Math.ceil((polygon.length - 1) / 2));

  const take = (start, length) => {
    const n = ring.length;
    const corners = [];
    const cuts = [];
    for (let k = 0; k < length; k++) {
      const at = ring[(start + k) % n];
      corners.push(at.point);
      // The last edge of the piece is the chord that freed it; the rest it had already.
      cuts.push(k === length - 1 ? true : at.cut);
    }
    pieces.push({points: corners, cuts});
    // What is left keeps every corner the piece did not consume, and the corner the chord
    // starts from now leaves along the chord.
    const rest = [];
    for (let k = 0; k < n; k++) {
      rest.push(ring[(start + length - 1 + k) % n]);
      if (k >= n - length + 1) break;
    }
    // What is left runs from the far end of the chord round to the near end, so the chord is
    // the edge leaving the last corner, closing the ring — not the edge leaving the first.
    // Flagging the first left the chord marked on the piece and unmarked on the remainder, so
    // only one of the two pulled back and that gap came out half the width of every other.
    rest[rest.length - 1] = {...rest[rest.length - 1], cut: true};
    ring = rest;
  };

  // Guarded rather than trusted: every step drops at least one corner, so it has to end.
  for (let guard = polygon.length; guard > 0 && ring.length > 4; guard--) {
    const n = ring.length;
    const points = ring.map((d) => d.point);

    let best = null;
    const turn = winding(points);
    // Most pieces come off as triangles; now and then one comes off four-sided.
    const wantQuad = random() < trapezoids;
    for (let i = 0; wantQuad && i < n; i++) {
      const quad = [0, 1, 2, 3].map((k) => points[(i + k) % n]);
      const lean = trapezoid(quad);
      if (lean === null) continue;
      if (!usable(points, (i + 3) % n, i)) continue;
      if (!clippable(points, i, 4, turn)) continue;
      const off = Math.abs(polygonArea(quad) - share);
      if (!best || off < best.off) best = {start: i, length: 4, off};
    }

    if (!best) {
      for (let i = 0; i < n; i++) {
        const tri = [0, 1, 2].map((k) => points[(i + k) % n]);
        if (!usable(points, (i + 2) % n, i)) continue;
        if (!clippable(points, i, 3, turn)) continue;
        const area = polygonArea(tri);
        if (area <= 0) continue;
        const off = Math.abs(area - share);
        if (!best || off < best.off) best = {start: i, length: 3, off};
      }
    }

    if (!best) break;
    take(best.start, best.length);
  }

  const last = {points: ring.map((d) => d.point), cuts: ring.map((d) => d.cut)};
  // Four corners left over are always split, never kept as one piece — into a triangle and a
  // trapezoid where the geometry allows it, and two triangles where it does not.
  if (last.points.length === 4) pieces.push(...splitQuad(last, random() < trapezoids));
  else pieces.push(last);
  return pieces;
}

// A piece is cut across the middle only while it is still big. Corner count is the wrong
// measure: a neck is six corners and four tenths of a percent of the picture, a veil is
// seventeen corners and a quarter of it, and only the second wants dividing. Gated on corners
// alone at six the veil was untouched, and at four the neck came apart into four uneven
// triangles including one at four hundredths of a percent.

// Divides a piece along the chord between two of its corners that halves its area most evenly,
// and keeps dividing until the parts are small enough to clip.
//
// Clipping can only take pieces off the edge: every ear is three or four corners in a row, and
// the chord that frees it joins two corners that were already neighbours but one. Nothing in
// that can cut across the middle of a shape. So a large outline comes apart into whatever its
// boundary happens to offer, which on a veil tracing a deep bay around a face was eleven
// pieces running from 0.12% of the picture to 5.92% — a spread of fifty-one to one.
//
// Cutting across first brings that to nine pieces and twelve to one. It is not better than
// that because the bay rules out half the chords: of the 119 lines between corners of that
// outline only 65 stay inside it, so the most even cut available is not very even.
function divide(piece, least) {
  const {points, cuts} = piece;
  const n = points.length;
  if (n <= 4 || polygonArea(points) <= least) return [piece];

  let best = null;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      // A chord joins corners that are not already joined by an edge.
      if ((j + 1) % n === i) continue;
      if (!usable(points, i, j)) continue;

      // Each side keeps the edges it had and gains the chord, which both sides mark, so the
      // gap opens along it from both pieces at once.
      const side = (from, to) => {
        const out = {points: [], cuts: []};
        for (let k = from; k !== to; k = (k + 1) % n) {
          out.points.push(points[k]);
          out.cuts.push(cuts[k]);
        }
        out.points.push(points[to]);
        out.cuts.push(true);
        return out;
      };
      const a = side(i, j);
      const b = side(j, i);
      if (a.points.length < 3 || b.points.length < 3) continue;
      const areaA = polygonArea(a.points);
      const areaB = polygonArea(b.points);
      if (!(areaA > 0) || !(areaB > 0)) continue;
      // Even halves are not the same thing as good halves. Scored on area alone this chord
      // search will trade a fat split for an evenly sized thin one: a five-corner hair offered
      // a cut at 0.85 balance leaving parts of 0.39 and 0.32 fatness, and one at 0.76 leaving
      // 0.52 and 0.49, and took the first — thinner pieces than not dividing at all. So the
      // shape of what the cut leaves counts as much as how evenly it divides.
      const balance = Math.min(areaA, areaB) / Math.max(areaA, areaB);
      const score = balance * Math.min(compactness(a.points), compactness(b.points));
      if (!best || score > best.score) best = {score, a, b};
    }
  }
  if (!best) return [piece];
  return [...divide(best.a, least), ...divide(best.b, least)];
}

// Takes a shape apart into triangles and trapezoids.
//
// A shape bigger than `least` is cut across the middle first, into parts of about the same
// size; every part is then clipped from its edge, a triangle or a trapezoid at a time.
const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;

// Drops a corner that lies exactly on the line between its neighbours.
//
// `splitQuad` cuts a four-sided piece by putting a point on one of its edges, so sewing those
// two halves back together returns the corner it introduced along with them — and the piece
// then counts five corners while having four, which is how a veil came to hold a "five-sided"
// piece whose first corner turned by 0.00 degrees. The outline does not move: the point being
// removed is already on the line.
//
// `cuts[k]` flags the edge leaving `points[k]`, so dropping corner k joins the edge arriving at
// it to the edge leaving it. That is only safe when the two agree — one flagged and one not
// would be a single straight edge that has to be both pulled back and left alone — so a corner
// between edges that disagree is kept, odd as it is.
function tidy({points, cuts}) {
  const n = points.length;
  if (n <= 3) return {points, cuts};
  const keep = points.map((b, i) => {
    const a = points[(i - 1 + n) % n];
    const c = points[(i + 1) % n];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const scale = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]);
    const straight = scale > 0 && Math.abs(cross) <= 1e-9 * scale;
    return !straight || cuts[(i - 1 + n) % n] !== cuts[i];
  });
  if (keep.every(Boolean) || keep.filter(Boolean).length < 3) return {points, cuts};
  return {points: points.filter((_, i) => keep[i]), cuts: cuts.filter((_, i) => keep[i])};
}

// Sews two pieces along the edge they share, dropping it and keeping every other edge's flag.
// Null when they do not share one.
function sew(a, b) {
  const na = a.points.length;
  const nb = b.points.length;
  for (let i = 0; i < na; i++) {
    const u = a.points[i];
    const v = a.points[(i + 1) % na];
    for (let j = 0; j < nb; j++) {
      if (!same(b.points[j], v) || !same(b.points[(j + 1) % nb], u)) continue;
      const points = [];
      const cuts = [];
      for (let k = 0; k < na; k++) {
        points.push(a.points[(i + 1 + k) % na]);
        // The corner that was u now leaves along b's edge instead of the shared one.
        cuts.push(k === na - 1 ? b.cuts[(j + 1) % nb] : a.cuts[(i + 1 + k) % na]);
      }
      for (let k = 1; k < nb - 1; k++) {
        points.push(b.points[(j + 1 + k) % nb]);
        cuts.push(b.cuts[(j + 1 + k) % nb]);
      }
      return tidy({points, cuts});
    }
  }
  return null;
}

// Gives a splinter back to the piece it was cut from.
//
// Clipping fat ears off a ring says nothing about what is left when the ears run out, and on
// a veil that remainder came back a quad barely thicker than a line — 0.0002 by the measure
// above, where every piece worth drawing was 0.15 or better. It is not a cut anything chose,
// so no rule about choosing cuts prevents it. Sewn back into whichever neighbour it shares an
// edge with it disappears, and the neighbour gains a corner or two; dropping it instead would
// leave a hole in the shape.
// A piece as it will be drawn, not as it was cut.
//
// Every chord is pulled back by half a gap before anything is painted, which takes a slice off
// each piece — and judging a piece before that happens is judging the wrong shape. A cloth on a
// profile came out of the clipping at 0.12% of the picture and a fatness of 0.13, both just
// inside what is allowed, and was drawn at 0.04% and 0.05: a splinter nobody chose and nothing
// here had looked at.
function asDrawn(piece, gap) {
  if (!(gap > 0) || !piece.cuts?.some(Boolean)) return piece.points;
  const opened = openEdges(piece.points, piece.cuts, gap);
  return opened.length >= 3 ? opened : piece.points;
}

// Whether a piece is worth drawing on its own: the two tests `absorb` sorts its candidates by,
// asked as a yes or no.
function worthDrawing(piece, smallest, gap) {
  const shown = asDrawn(piece, gap);
  if (compactness(shown) < MIN_FAT) return false;
  return !(smallest > 0) || Math.abs(polygonArea(shown)) >= smallest;
}

// A union, cut up again.
//
// Sewing two pieces together drops the edge they shared and keeps the rest, so a union of two
// triangles has four corners and a union involving a quad has five or more. Nothing below here
// cut it again, so whatever came out of the sewing is what got drawn — and on a reported
// portrait that was a concave, stair-stepped five-sided piece at 5% of the picture, sitting
// among triangles. A neck came back as the whole shape it started as, for the same reason.
//
// The result is taken only when every piece of it is worth drawing. Without that test this
// would hand back the splinter the merge had just removed, `absorb` would merge it again, and
// the two steps would undo one another for as long as the guard allowed. Refusing on that
// condition also keeps the loop's promise that nothing it has already accepted comes back:
// re-cut pieces all pass, so none of them can be the thing that is merged next round.
//
// When the re-cut cannot be had cleanly the union stays whole. A piece of five corners is worse
// than one of four, but it is better than the splinter that the merge existed to remove.
function recut(joined, smallest, gap, {random, trapezoids}) {
  if (joined.points.length <= 4) return [joined];
  const cut = clip(joined.points, joined.cuts, {random, trapezoids});
  // One piece back means `clip` found nothing to take and handed the ring over unchanged.
  if (cut.length < 2) return [joined];
  if (!cut.every((piece) => piece.points.length >= 3 && polygonArea(piece.points) > 0)) return [joined];
  if (!cut.every((piece) => worthDrawing(piece, smallest, gap))) return [joined];
  return cut;
}

function absorb(pieces, smallest, gap, {random, trapezoids}) {
  let out = pieces;
  // Guarded rather than trusted: each round either merges two pieces or stops.
  for (let guard = pieces.length; guard > 0; guard--) {
    // Everything not worth drawing on its own, worst first. A piece can fail either test: a
    // splinter is too thin to read as a shape, and a crumb is too small to be seen whatever its
    // shape. Judging only thinness left a piece eight thousandths of a percent of a beanie on
    // the page, a fat little triangle far too small to mean anything.
    const wanting = out
      .map((piece, i) => {
        const shown = asDrawn(piece, gap);
        return {
          i,
          badness: Math.min(
            compactness(shown) / MIN_FAT,
            smallest > 0 ? Math.abs(polygonArea(shown)) / smallest : 1,
            // A needle counts against a piece the way thinness and smallness already do.
            // `trimNeedles` takes a spike off a piece of four corners or more by dropping the
            // corner, and cannot help a triangle, where dropping a corner leaves a line. The
            // move that is available for a triangle is the one this loop already makes: sew it
            // into a neighbour. That gives a quad, `recut` tries it, and whatever survives goes
            // through `trimNeedles` with a corner it can now afford to lose.
            sharpestCorner(shown) / MIN_CORNER,
          ),
        };
      })
      .filter((d) => d.badness < 1)
      .sort((a, b) => a.badness - b.badness);

    // The first one that has somewhere to go. A piece shares an edge with nobody when the
    // pieces beside it were themselves merged away, and giving up there used to abandon every
    // other splinter behind it — a profile kept one at five hundredths of a percent that way.
    let merged = false;
    const stranded = [];
    for (const {i: worst} of wanting) {
      // Whichever neighbour makes the fattest union of the two — but a union of four corners
      // or fewer is preferred to a fatter one with more, however much fatter it is.
      //
      // Sewing drops the shared edge and keeps the rest, so two triangles make a quad and
      // anything involving a quad makes five corners or more. Nothing downstream cuts that up,
      // so picking on fatness alone was how a piece that is neither a triangle nor a trapezoid
      // reached the page: on one reported portrait a concave, stair-stepped five-sided piece at
      // 5% of the picture. Sorting on the corner count first keeps the merge inside the
      // vocabulary whenever the shape allows, and `recut` below deals with the times it cannot.
      let best = null;
      for (let i = 0; i < out.length; i++) {
        if (i === worst) continue;
        const joined = sew(out[worst], out[i]) ?? sew(out[i], out[worst]);
        if (!joined || polygonArea(joined.points) <= 0) continue;
        const fat = compactness(asDrawn(joined, gap));
        const plain = joined.points.length <= 4;
        // Corner count first, fatness second.
        const better = !best || (plain === best.plain ? fat > best.fat : plain);
        if (better) best = {fat, plain, i, joined};
      }
      if (!best) {
        stranded.push(worst);
        continue;
      }
      out = out
        .filter((_, i) => i !== worst && i !== best.i)
        .concat(recut(best.joined, smallest, gap, {random, trapezoids}));
      merged = true;
      break;
    }
    // Nothing merged and some piece had nowhere to merge to: those are dropped.
    //
    // A piece reaches this list only by being too thin or too small to be worth drawing *and*
    // sharing an edge with nothing — the pieces that would have taken it in were themselves
    // merged away. Keeping it drew a splinter nobody chose: a neck left a horn of a tenth of a
    // percent on a reported portrait, and a cloth a needle at 0.07 fatness, both sitting among
    // whole triangles and both reported as wrong.
    //
    // Dropping leaves a hole where the piece was, which is why merging is still tried first and
    // tried against every other piece before it comes to this. But a hole the size of a piece
    // too small to see is not a hole anybody sees, and the alternative is not a filled shape —
    // it is the splinter.
    if (!merged) {
      if (!stranded.length) break;
      const gone = new Set(stranded);
      // Never all of them. A shape that got this far cleared `speck`, which is where a shape
      // too small to draw is refused, and `absorb` emptying it would delete it from the picture
      // outright — a hole the size of the whole shape, which is the one thing dropping a
      // splinter exists to avoid. A thin band of 8000px2, eight times the floor, went that way:
      // it carves into one piece, that piece is the shape, and nothing can be merged with it.
      // Where every piece is wanting and none can be merged, the largest stays and is drawn.
      if (gone.size >= out.length) {
        let keep = 0;
        for (let i = 1; i < out.length; i++) {
          if (Math.abs(polygonArea(asDrawn(out[i], gap))) > Math.abs(polygonArea(asDrawn(out[keep], gap)))) keep = i;
        }
        gone.delete(keep);
      }
      out = out.filter((_, i) => !gone.has(i));
      continue;
    }
  }
  return out;
}

// The sharpest a corner may be before the piece is growing a needle out of it.
//
// Eight degrees, which sounds generous and is not: of 170 pieces measured across sixteen
// portraits only six have a corner under it, and the piece that prompted this had one of 1.4
// while the next worst in the whole set was 4.6. A needle is an outlier, not a tail.
const MIN_CORNER = (8 * Math.PI) / 180;

// The sharpest corner of a ring, in radians. `Infinity` for anything that is not a polygon, so
// a caller comparing it against a threshold reads that as blunt rather than as a needle.
function sharpestCorner(points) {
  if (points.length < 3) return Infinity;
  let least = Infinity;
  for (let i = 0, n = points.length; i < n; i++) {
    least = Math.min(least, corner(points[(i - 1 + n) % n], points[i], points[(i + 1) % n]));
  }
  return least;
}

// The angle a corner turns through, at `b`, between its neighbours.
function corner(a, b, c) {
  const u = [a[0] - b[0], a[1] - b[1]];
  const v = [c[0] - b[0], c[1] - b[1]];
  return Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]));
}

/**
 * Takes the needles off a piece: a corner so sharp that what sits beyond it is a splinter.
 *
 * A piece can pass every test here and still be wrong to look at. One reported cloth measured
 * 7% of the picture with a fatness of 0.186 — above the floor — and a bounding box no worse than
 * three to one, and it was drawn as a fat triangle with a hair-thin band running the full width
 * of the image off one side of it. Nothing caught it because nothing was looking at it in the
 * right place: area, fatness and aspect all describe the piece as a whole, and the fault was one
 * corner of it turning 1.4 degrees.
 *
 * So the needle comes off rather than the piece. That distinction is the whole of it: the piece
 * is 7% of the drawing and refusing it would leave a hole far worse than the splinter, which is
 * the mistake `absorb` had to be stopped from making a commit ago. Taking the corner away costs
 * 8% of this piece and lifts its fatness from 0.186 to 0.584.
 *
 * The edge that replaces the two is a chord if either of them was. This was the longer edge's
 * flag at first, on the reasoning that the long side is what the piece is really bounded by, and
 * that was wrong in the one way that matters: the piece on the far side of a chord still carries
 * its own flag, so dropping this one left `openEdges` pulling back from one side only and the
 * seam came out at about half width — 10.4px against a 17.6px slice on `portraitPair`. `tidy`
 * below refuses to merge two edges that disagree for exactly this reason; here refusing is not
 * available, because the needle that prompted all this stands on a silhouette and a chord that
 * disagree, so the flags are combined instead. The cost is that the silhouette part of the new
 * edge retreats too, by half a slice, which makes the shape a few pixels smaller and is not
 * visible. A half-width seam is.
 *
 * Only a corner that turns the way the ring does. `corner` measures an angle without a sign, so
 * a reflex corner of 355 degrees reads the same as a spike of 5 — and removing that one fills a
 * notch in rather than shaving a spike off, growing the piece outside its own outline. Nothing
 * `carve` emits today is anywhere near it, the sharpest reflex across the fixtures being 117
 * degrees, so this is a guard against a shape that has not turned up rather than a fix.
 *
 * Never below a triangle, and one corner at a time: taking a needle off can leave the corner
 * beside it sharper than it was.
 *
 * This is deliberately not part of `carve`. The pieces `carve` returns tile the shape they came
 * from, exactly, and replay.test.js asserts it to one part in a million — it is how a bug that
 * loses or duplicates area gets caught. Trimming removes area on purpose, so it belongs here,
 * with the gap-opening, where a piece stops being a tiling and becomes something drawn.
 */
export function trimNeedles({points, cuts}) {
  let p = points;
  let c = cuts;
  for (let guard = p.length; guard > 0 && p.length > 3; guard--) {
    const n = p.length;
    const turn = winding(p);
    let at = -1;
    let sharpest = MIN_CORNER;
    for (let i = 0; i < n; i++) {
      const a = p[(i - 1 + n) % n];
      const b = p[i];
      const c2 = p[(i + 1) % n];
      // Convex, the way this ring runs. A reflex corner is a notch, not a needle.
      if (side(a, b, c2) * turn <= 0) continue;
      const angle = corner(a, b, c2);
      if (angle < sharpest) {
        sharpest = angle;
        at = i;
      }
    }
    if (at < 0) break;
    const prev = (at - 1 + n) % n;
    const flag = c[prev] || c[at];
    p = p.filter((_, i) => i !== at);
    c = c.filter((_, i) => i !== at);
    // Dropping the first corner shifts every index down, so the edge that was `prev` — the last
    // one — is now the last of the shorter array rather than still at `prev`.
    c[at === 0 ? c.length - 1 : prev] = flag;
  }
  return {points: p, cuts: c};
}

// `least` is the size above which a shape is cut across the middle before being clipped from
// its edge. `smallest` is the size below which a finished piece is given back to a neighbour
// rather than drawn on its own, and `gap` is how wide the seam along a chord will be opened —
// needed here because a piece is judged at the size it will be drawn, not the size it was cut.
export function carve(polygon, {random = () => 1, trapezoids = 0, least = Infinity, smallest = 0, gap = 0} = {}) {
  if (polygon.length < 3) return null;
  const whole = {points: polygon, cuts: polygon.map(() => false)};
  const pieces = divide(whole, least).flatMap((part) => clip(part.points, part.cuts, {random, trapezoids}));
  return absorb(
    pieces.filter((piece) => piece.points.length >= 3 && polygonArea(piece.points) > 0),
    smallest,
    gap,
    {random, trapezoids},
  );
}
