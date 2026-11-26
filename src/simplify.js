function pointLineDistance([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (!l2) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function step(points, tolerance, first, last, keep) {
  let furthest = 0;
  let split = -1;
  for (let i = first + 1; i < last; i++) {
    const d = pointLineDistance(points[i], points[first], points[last]);
    if (d > furthest) {
      furthest = d;
      split = i;
    }
  }
  if (split > 0 && furthest > tolerance) {
    keep[split] = true;
    step(points, tolerance, first, split, keep);
    step(points, tolerance, split, last, keep);
  }
}

// Douglas-Peucker over an open path: every dropped point lies within tolerance of the line
// that replaces it, so the result never strays further than that from the original anywhere.
// The two ends are always kept, which is what holds a chain of arcs together.
export function simplify(points, tolerance) {
  const n = points.length;
  if (n < 3) return points.slice();
  const keep = new Array(n).fill(false);
  keep[0] = true;
  keep[n - 1] = true;
  step(points, tolerance, 0, n - 1, keep);
  return points.filter((_, i) => keep[i]);
}
