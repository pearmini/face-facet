import {polygonArea} from "./polygon.js";
import {simplifyTo} from "./simplify.js";

// Corners to choose from. The ring is coarsened to this many first, since searching every
// traced point would mean millions of combinations for nothing: neighbouring points a pixel
// apart make the same shape.
const POOL = 16;

// Points used to measure how much of a region a shape covers. Enough to separate candidates,
// few enough that thousands of them can be weighed.
const PROBES = 240;

function contains(polygon, [px, py]) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// A scatter of points inside the region, laid on a grid rather than at random so the same
// region always measures the same way.
function probes(ring) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(maxX - minX, 1e-6) / Math.max(maxY - minY, 1e-6);
  const rows = Math.max(4, Math.round(Math.sqrt(PROBES / span)));
  const columns = Math.max(4, Math.round(rows * span));
  const inside = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const p = [minX + ((c + 0.5) / columns) * (maxX - minX), minY + ((r + 0.5) / rows) * (maxY - minY)];
      if (contains(ring, p)) inside.push(p);
    }
  }
  return inside;
}

// The corners that cover the most of a region, rather than the ones that follow its edge most
// closely.
//
// Simplification chases the path: it keeps whatever strays furthest from the line being drawn,
// which is the right question when the line is the point and the wrong one when the area is.
// On a broad flat region the three it keeps are nearly in a row and the shape collapses to
// cover nothing at all; on a lopsided one it gives up a fifth of the area. Here every choice of
// corners is weighed by how much of the region it actually covers.
//
// Scored on the area it covers less the area it spills, so a shape is not rewarded for
// swallowing ground that was never its own. Only worth doing while the count is small enough
// that the choices can all be tried, which is where simplification is at its worst anyway.
//
// Returns how much of the region it covers along with the corners, so a caller can tell
// whether another corner would be worth taking.
export function bestCover(ring, count) {
  const pool = simplifyTo(ring, POOL);
  if (pool.length <= count) return {points: pool, covered: 1};
  const inside = probes(ring);
  if (inside.length < 8) return {points: simplifyTo(ring, count), covered: 1};
  const weight = polygonArea(ring) / inside.length;

  let best = null;
  const chosen = new Array(count);
  const walk = (start, depth) => {
    if (depth === count) {
      const polygon = chosen.map((i) => pool[i]);
      const area = polygonArea(polygon);
      if (area <= 0) return;
      let covered = 0;
      for (const p of inside) if (contains(polygon, p)) covered++;
      // Equivalent to the least disagreement between the shape and the region.
      const score = 2 * covered * weight - area;
      if (!best || score > best.score) best = {score, points: polygon, covered: covered / inside.length};
      return;
    }
    // Leave room for the corners still to be picked.
    for (let i = start; i <= pool.length - (count - depth); i++) {
      chosen[depth] = i;
      walk(i + 1, depth + 1);
    }
  };
  walk(0, 0);

  return best ?? {points: simplifyTo(ring, count), covered: 1};
}
