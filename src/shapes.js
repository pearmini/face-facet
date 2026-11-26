import {fitEllipse} from "./ellipse.js";
import {grow, maskToContours} from "./contour.js";
import {compactness, overlapArea, polygonArea, shrink} from "./polygon.js";
import {simplifyTo} from "./simplify.js";
import {triangulate, mergeTriangles} from "./triangulate.js";

// Regions are placed from the middle of the face outwards, and each one has to stay clear of
// everything placed before it. The features go first because they are small, so clipping costs
// them proportionally the most, and because they carry the likeness. A hat covers hair rather
// than the other way round, so hair is the one that yields.
const PLACEMENT_ORDER = [
  "leftIris",
  "rightIris",
  "nose",
  "mouth",
  "leftEar",
  "rightEar",
  "hat",
  "hair",
  "neck",
  "cloth",
];

// Drops the repeated closing vertex of a contour ring.
function openRing(ring) {
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  return fx === lx && fy === ly ? ring.slice(0, -1) : ring;
}

// The mask comes back at the model's own resolution, so its contours are lifted into image
// space before anything is fitted to them: a rotated ellipse cannot be scaled after the fact.
function contoursInImageSpace(mask, width, height, inset = 0) {
  const sx = width / mask.width;
  const sy = height / mask.height;
  return maskToContours(grow(mask, -inset)).map((ring) => openRing(ring).map(([x, y]) => [x * sx, y * sy]));
}

// A feature as a polygon, so it can be measured against the regions that come after it.
function featureOutline(shape) {
  if (shape.type === "polygon") return shape.points;
  const steps = 24;
  const rx = shape.type === "circle" ? shape.radius : shape.rx;
  const ry = shape.type === "circle" ? shape.radius : shape.ry;
  const rotate = shape.rotate ?? 0;
  const cos = Math.cos(rotate);
  const sin = Math.sin(rotate);
  return Array.from({length: steps}, (_, i) => {
    const a = (2 * Math.PI * i) / steps;
    const x = rx * Math.cos(a);
    const y = ry * Math.sin(a);
    return [shape.cx + x * cos - y * sin, shape.cy + x * sin + y * cos];
  });
}

function orderedRegions(regions) {
  const entries = Object.entries(regions);
  const rank = (name) => {
    const i = PLACEMENT_ORDER.indexOf(name);
    return i < 0 ? PLACEMENT_ORDER.length : i;
  };
  return entries.sort((a, b) => rank(a[0]) - rank(b[0]));
}

// The simplest outline for this ring that keeps clear of what is already placed.
//
// The masks behind these regions are disjoint, so any overlap is something simplification
// introduced and more vertices will always remove it. Vertices are spent first because they
// cost nothing but detail; only once the budget runs out does the region give up area.
function placeRing(ring, placed, {detail, tolerance, detailSteps, detailStep, inset, insetStep}) {
  let best = null;
  let budget = detail;
  let pulled = 0;

  for (let attempt = 0; attempt <= detailSteps; attempt++) {
    const candidate = simplifyTo(pulled ? shrink(ring, pulled) : ring, budget);
    if (candidate.length < 3) break;
    const over = overlapArea(candidate, placed);
    if (best === null || over < best.over) best = {points: candidate, over};
    if (over <= polygonArea(candidate) * tolerance) return candidate;
    if (attempt < detailSteps / 2) budget += detailStep;
    else pulled += insetStep;
  }

  return best?.points ?? simplifyTo(ring, detail);
}

// detail is the vertex budget each region starts from, raised step by step while a region still
// overlaps its neighbours, then traded for inset once the budget stops helping. tolerance is the
// share of its own area a region may overlap before it is considered placed.
//
// inset moves every region edge inwards by that many mask pixels before anything is traced,
// which buys separation everywhere at the cost of area; placement handles conflicts on its own,
// so this is only a head start.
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
    inset = 0,
    tolerance = 0.01,
    detailSteps = 8,
    detailStep = 2,
    insetStep = 0.02,
    minArea = 0,
    minCompactness = 0,
  } = {},
) {
  const features = [];
  const facets = [];
  const outlines = [];
  const contours = [];
  // Every outline accepted so far, which each new region has to stay clear of.
  const placed = [];

  for (const [name, region] of orderedRegions(regions)) {
    switch (region.type) {
      case "circle": {
        const shape = {type: "circle", region: name, feature: true, cx: region.cx, cy: region.cy, radius: region.radius};
        features.push(shape);
        placed.push(featureOutline(shape));
        break;
      }
      case "triangle": {
        const shape = {type: "polygon", region: name, feature: true, points: region.points};
        features.push(shape);
        placed.push(featureOutline(shape));
        break;
      }
      case "ellipse": {
        const [ring] = contoursInImageSpace(region.mask, width, height);
        if (!ring || ring.length < 3) break;
        contours.push({type: "polygon", region: name, points: ring});
        const ellipse = fitEllipse(ring);
        const shape = {
          type: "ellipse",
          region: name,
          feature: true,
          cx: ellipse.cx,
          cy: ellipse.cy,
          rx: ellipse.rx * 0.8,
          ry: ellipse.ry * 0.8,
          rotate: ellipse.rotate,
        };
        features.push(shape);
        placed.push(featureOutline(shape));
        break;
      }
      case "contour": {
        // Traced without the inset, so these are the boundaries the segmenter actually drew:
        // one label per pixel, meeting their neighbours exactly rather than growing across them.
        const traced = contoursInImageSpace(region.mask, width, height);
        for (const ring of traced) {
          if (ring.length >= 3) contours.push({type: "polygon", region: name, points: ring});
        }
        // Each disjoint part of the region is placed and faceted on its own.
        const pulled = inset ? contoursInImageSpace(region.mask, width, height, inset) : traced;
        for (const ring of pulled) {
          if (ring.length < 3) continue;
          const polygon = placeRing(ring, placed, {detail, tolerance, detailSteps, detailStep, insetStep});
          if (polygon.length < 3) continue;
          placed.push(polygon);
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
        break;
      }
    }
  }

  // shapes are the drawable geometry. The other two are the stages behind them: contours as
  // marching squares traced them, and outlines once simplified and placed clear of their
  // neighbours. An ear appears in contours as its traced ring and in outlines as the fitted
  // ellipse.
  const landmarkFeatures = features.filter((shape) => shape.type !== "ellipse");
  return {
    shapes: [...facets, ...features],
    outlines: [...outlines, ...features],
    contours: [...contours, ...landmarkFeatures],
  };
}
