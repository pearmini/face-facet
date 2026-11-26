import {fitEllipse} from "./ellipse.js";
import {grow, maskToContours} from "./contour.js";
import {compactness, polygonArea, shrink} from "./polygon.js";
import {simplifyTogether} from "./topology.js";
import {triangulate, mergeTriangles} from "./triangulate.js";

// Regions are drawn from the outside in, so the features land on top of what surrounds them.
// A hat covers hair rather than the other way round.
const PAINT_ORDER = ["cloth", "neck", "hair", "hat"];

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

function paintRank(name) {
  const i = PAINT_ORDER.indexOf(name);
  return i < 0 ? PAINT_ORDER.length : i;
}

// tolerance is how far an outline may stray from the boundary it was traced from, as a
// fraction of the smaller side of the image. The regions are simplified against one shared
// topology, so a border between two of them is simplified once and belongs to both.
//
// inset moves every region edge inwards by that many mask pixels before anything is traced.
// Shared borders no longer need it to stay apart, so it is only there to open the regions up.
//
// clearance keeps the regions off the features, as a fraction of the smaller side of the image.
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
    tolerance = 0.02,
    gap = 0,
    inset = 0,
    clearance = 0.03,
    minArea = 0,
    minCompactness = 0,
  } = {},
) {
  const features = [];
  const facets = [];
  const outlines = [];
  const contours = [];

  // The features first, so the regions can be held clear of them.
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

  // Every region traced at once, since they are simplified against one another.
  const traced = {};
  const pulled = {};
  for (const [name, region] of Object.entries(regions)) {
    if (region.type !== "contour") continue;
    const rings = contoursInImageSpace(region.mask, width, height);
    traced[name] = rings;
    for (const ring of rings) {
      if (ring.length >= 3) contours.push({type: "polygon", region: name, points: ring});
    }
    pulled[name] = inset ? contoursInImageSpace(region.mask, width, height, inset) : rings;
  }

  const zones = features.map((shape) => featureZone(shape, clearance * Math.min(width, height)));
  const simplified = simplifyTogether(pulled, {
    tolerance: tolerance * Math.min(width, height),
    // Applied to the shared arcs, so a border held off a feature moves for both its regions.
    adjust: zones.length ? (point) => zones.reduce(pushOut, point) : undefined,
  });

  for (const name of Object.keys(simplified).sort((a, b) => paintRank(a) - paintRank(b))) {
    for (const polygon of simplified[name]) {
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

  // shapes are the drawable geometry. The other two are the stages behind them: contours as
  // marching squares traced them, and outlines once simplified. An ear appears in contours as
  // its traced ring and in outlines as the fitted ellipse.
  const landmarkFeatures = features.filter((shape) => shape.type !== "ellipse");
  return {
    shapes: [...facets, ...features],
    outlines: [...outlines, ...features],
    contours: [...contours, ...landmarkFeatures],
  };
}
