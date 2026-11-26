import polygonClipping from "polygon-clipping";

// Area two polygons share. The masks behind them are disjoint, so anything here is something
// simplification introduced by pulling their shared border to two different places.
export function overlapArea(points, placed) {
  let total = 0;
  for (const other of placed) {
    let intersection;
    try {
      intersection = polygonClipping.intersection([points], [other]);
    } catch {
      // The library throws on some degenerate rings. Treat those as touching, so the caller
      // keeps adding points rather than accepting a shape it could not measure.
      return Infinity;
    }
    for (const polygon of intersection) total += polygonArea(polygon[0]);
  }
  return total;
}

// A region is carried as a list of rings: the outline first, then any holes punched in it —
// hair wrapping round a face leaves one.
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
