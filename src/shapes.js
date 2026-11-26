import {fitEllipse} from "./ellipse.js";
import {dilate, maskToContours} from "./contour.js";
import {compactness, polygonArea, shrink} from "./polygon.js";
import {simplifyTo} from "./simplify.js";
import {triangulate, mergeTriangles} from "./triangulate.js";

// Drops the repeated closing vertex of a contour ring.
function openRing(ring) {
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  return fx === lx && fy === ly ? ring.slice(0, -1) : ring;
}

// The mask comes back at the model's own resolution, so its contours are lifted into image
// space before anything is fitted to them: a rotated ellipse cannot be scaled after the fact.
function contoursInImageSpace(mask, width, height, overlap = 0) {
  const sx = width / mask.width;
  const sy = height / mask.height;
  return maskToContours(dilate(mask, overlap)).map((ring) => openRing(ring).map(([x, y]) => [x * sx, y * sy]));
}

// The area a feature claims, grown by the clearance, as an ellipse.
function featureZone(shape, clearance) {
  if (shape.type === "circle") {
    const r = shape.radius + clearance;
    return {cx: shape.cx, cy: shape.cy, rx: r, ry: r, rotate: 0};
  }
  if (shape.type === "ellipse") {
    return {cx: shape.cx, cy: shape.cy, rx: shape.rx + clearance, ry: shape.ry + clearance, rotate: shape.rotate};
  }
  let cx = 0;
  let cy = 0;
  for (const [x, y] of shape.points) {
    cx += x;
    cy += y;
  }
  cx /= shape.points.length;
  cy /= shape.points.length;
  let r = 0;
  for (const [x, y] of shape.points) r = Math.max(r, Math.hypot(x - cx, y - cy));
  return {cx, cy, rx: r + clearance, ry: r + clearance, rotate: 0};
}

// Slides a point out to the rim of a zone it has strayed into, leaving it where it is otherwise.
function pushOut([x, y], {cx, cy, rx, ry, rotate}) {
  const cos = Math.cos(rotate);
  const sin = Math.sin(rotate);
  const dx = x - cx;
  const dy = y - cy;
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const t = Math.hypot(lx / rx, ly / ry);
  if (t >= 1) return [x, y];
  if (!t) return [cx + rx * cos, cy + rx * sin];
  const px = lx / t;
  const py = ly / t;
  return [cx + px * cos - py * sin, cy + px * sin + py * cos];
}

// overlap grows each region by that many mask pixels so neighbours tuck under one another
// instead of leaving a wedge of background along a shared border. It needs to cover about half
// the divergence between their simplified borders, which at detail 6 runs to roughly 14 pixels.
//
// minArea drops facets below that fraction of their part, clearing the slivers that
// near-collinear vertices leave behind; around 0.01 catches them. minCompactness drops long
// spikes that carry enough area to survive minArea; facets worth keeping measure about 0.22
// and up, spikes fall below 0.12. Both are off at 0.
export function faceShapes(
  regions,
  {
    width,
    height,
    random,
    mergeRate = 0,
    detail = 7,
    gap = 0,
    clearance = 0.03,
    overlap = 6,
    minArea = 0,
    minCompactness = 0,
  } = {},
) {
  const features = [];
  const facets = [];
  const outlines = [];
  const contours = [];

  // The features come first so the surrounding regions can be kept clear of them.
  for (const [name, region] of Object.entries(regions)) {
    switch (region.type) {
      case "circle": {
        features.push({type: "circle", region: name, feature: true, cx: region.cx, cy: region.cy, radius: region.radius});
        break;
      }
      case "triangle": {
        features.push({type: "polygon", region: name, feature: true, points: region.points});
        break;
      }
      case "ellipse": {
        const [ring] = contoursInImageSpace(region.mask, width, height);
        if (!ring || ring.length < 3) break;
        contours.push({type: "polygon", region: name, points: ring});
        const ellipse = fitEllipse(ring);
        features.push({
          type: "ellipse",
          region: name,
          feature: true,
          cx: ellipse.cx,
          cy: ellipse.cy,
          rx: ellipse.rx * 0.8,
          ry: ellipse.ry * 0.8,
          rotate: ellipse.rotate,
        });
        break;
      }
    }
  }

  const zones = features.map((shape) => featureZone(shape, clearance * Math.min(width, height)));

  for (const [name, region] of Object.entries(regions)) {
    if (region.type !== "contour") continue;
    // Traced without the overlap, so these are the boundaries the segmenter actually drew:
    // one label per pixel, meeting their neighbours exactly rather than growing across them.
    const traced = contoursInImageSpace(region.mask, width, height);
    for (const ring of traced) {
      if (ring.length >= 3) contours.push({type: "polygon", region: name, points: ring});
    }
    // Each disjoint part of the region is faceted on its own.
    const grown = overlap > 0 ? contoursInImageSpace(region.mask, width, height, overlap) : traced;
    for (const ring of grown) {
      if (ring.length < 3) continue;
      // Clearing the simplified ring rather than each facet keeps shared vertices in step,
      // so neighbouring facets stay joined along their edges.
      const polygon = simplifyTo(ring, detail).map((point) => zones.reduce(pushOut, point));
      if (polygon.length < 3) continue;
      outlines.push({type: "polygon", region: name, points: polygon});
      const triangles = triangulate(polygon);
      if (!triangles.length) continue;
      const areaFloor = polygonArea(polygon) * minArea;
      for (const poly of mergeTriangles(triangles, {random, rate: mergeRate})) {
        const points = poly.map((vi) => polygon[vi]);
        if (minArea && polygonArea(points) < areaFloor) continue;
        if (minCompactness && compactness(points) < minCompactness) continue;
        facets.push({type: "polygon", region: name, feature: false, points: shrink(points, gap)});
      }
    }
  }

  // shapes are the drawable geometry. outlines are the same regions before they were cut into
  // facets, and contours the rings marching squares traced before they were simplified, so the
  // two together show what the simplification decided. An ear appears in contours as its traced
  // ring and in outlines as the ellipse fitted to it.
  return {
    shapes: [...facets, ...features],
    outlines: [...outlines, ...features],
    contours: [...contours, ...features.filter((shape) => shape.type !== "ellipse")],
  };
}
