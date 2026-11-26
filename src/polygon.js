import polygonClipping from "polygon-clipping";

// Area two polygons share. The masks behind them are disjoint, so anything here is something
// simplification introduced by pulling their shared border to two different places.
export function overlapArea(rings, placed) {
  let total = 0;
  for (const other of placed) {
    let intersection;
    try {
      intersection = polygonClipping.intersection(rings, other);
    } catch {
      // The library throws on some degenerate rings. Treat those as touching, so the caller
      // keeps adding points rather than accepting a shape it could not measure.
      return Infinity;
    }
    for (const polygon of intersection) total += ringsArea(polygon);
  }
  return total;
}

// Area where two polygons disagree: what one covers and the other does not, both ways round.
// Measured against the ring it was simplified from, this is how much of a region's shape a
// simplified outline gave up.
export function differenceArea(rings, other) {
  try {
    let total = 0;
    for (const polygon of polygonClipping.xor(rings, other)) total += ringsArea(polygon);
    return total;
  } catch {
    return Infinity;
  }
}

// Cuts away just the part of a shape that strays onto those already down.
//
// Pulling the whole shape in instead is far too blunt: every edge has to retreat until the
// worst corner is clear, so a hairline overlap along one side can cost most of the shape. This
// takes only the sliver that was in the way, and the cut runs along the neighbour's own edge,
// so the two meet cleanly and the shape keeps its area and its character.
// A fragment this much smaller than the largest is a sliver left by the cut, not a part of
// the region worth drawing.
const MIN_FRAGMENT = 0.04;

export function clipToClear(rings, placed) {
  if (!placed.length) return [rings];
  let pieces;
  try {
    pieces = polygonClipping.difference(rings, ...placed);
  } catch {
    return [rings];
  }
  // Cutting can shear a region into several: hair arching over a head is severed by the face
  // into one fall either side. Both are kept — taking only the largest left a head of hair on
  // one side of the portrait and nothing on the other.
  const kept = [];
  let most = 0;
  for (const piece of pieces) {
    const cleaned = piece.map(openRing).filter((ring) => ring.length >= 3);
    if (!cleaned.length) continue;
    const area = ringsArea(cleaned);
    most = Math.max(most, area);
    kept.push({rings: cleaned, area});
  }
  return kept.filter((d) => d.area >= most * MIN_FRAGMENT).map((d) => d.rings);
}

// Rings come back from clipping closed, with the last point repeating the first, and sometimes
// with neighbours a hair apart; neither is worth carrying.
export function openRing(ring) {
  const out = [];
  for (const p of ring) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-9) out.push(p);
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9) out.pop();
  }
  return out;
}

// A shape is carried as a list of rings: the outline first, then any holes punched in it —
// hair wrapping right round a face leaves one. This is the shape polygon-clipping takes too.
export function ringsArea(rings) {
  let area = polygonArea(rings[0]);
  for (let i = 1; i < rings.length; i++) area -= polygonArea(rings[i]);
  return Math.max(0, area);
}

export function polygonArea(points) {
  let sum = 0;
  for (let i = 0, n = points.length; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    sum += x0 * y1 - x1 * y0;
  }
  return Math.abs(sum / 2);
}

// How round a polygon is, by the isoperimetric quotient: 1 for a circle, about 0.60 for an
// equilateral triangle, and towards 0 as it degenerates into a spike.
export function compactness(points) {
  let perimeter = 0;
  for (let i = 0, n = points.length; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    perimeter += Math.hypot(x1 - x0, y1 - y0);
  }
  if (!perimeter) return 0;
  return (4 * Math.PI * polygonArea(points)) / (perimeter * perimeter);
}

// Pulls a polygon in towards its centre so neighbouring facets read as separate shapes
// instead of one continuous surface.
export function shrink(points, amount) {
  if (!amount) return points;
  let cx = 0;
  let cy = 0;
  for (const [x, y] of points) {
    cx += x;
    cy += y;
  }
  cx /= points.length;
  cy /= points.length;
  const k = 1 - amount;
  return points.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
}
