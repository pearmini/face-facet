import {polygonArea} from "./polygon.js";

// How lopsided a split may be before it stops counting as a split at all: below this the
// smaller piece is a sliver and the larger is very nearly the whole shape.
const MIN_BALANCE = 0.4;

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
  let halves = null;
  for (const parts of across) {
    const evenness = balance(parts);
    if (evenness !== null && (!halves || evenness > halves.evenness)) halves = {evenness, parts};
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
// triangles is what gives it its variety. `quads` is how often one is drawn for, and `random`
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
export function carve(polygon, {random = () => 1, quads = 0} = {}) {
  if (polygon.length < 3) return null;
  let ring = polygon.map((point, i) => ({point, cut: false, index: i}));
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
    // Most pieces come off as triangles; now and then one comes off four-sided.
    const wantQuad = random() < quads;
    for (let i = 0; wantQuad && i < n; i++) {
      const quad = [0, 1, 2, 3].map((k) => points[(i + k) % n]);
      const lean = trapezoid(quad);
      if (lean === null) continue;
      if (!usable(points, (i + 3) % n, i)) continue;
      const off = Math.abs(polygonArea(quad) - share);
      if (!best || off < best.off) best = {start: i, length: 4, off};
    }

    if (!best) {
      for (let i = 0; i < n; i++) {
        const tri = [0, 1, 2].map((k) => points[(i + k) % n]);
        if (!usable(points, (i + 2) % n, i)) continue;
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
  if (last.points.length === 4) pieces.push(...splitQuad(last, random() < quads));
  else pieces.push(last);
  return pieces.filter((piece) => piece.points.length >= 3 && polygonArea(piece.points) > 0);
}
