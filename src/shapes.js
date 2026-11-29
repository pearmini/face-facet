import {fitEllipse} from "./ellipse.js";
import {grow, maskToContours} from "./contour.js";
import {decompose} from "./decompose.js";
import {compactness, overlapArea, polygonArea, ringsArea} from "./polygon.js";
import {bestCover} from "./cover.js";
import {separate} from "./separate.js";
import {prune, simplifyTo} from "./simplify.js";
import {openEdges, withoutNeedles} from "./triangulate.js";
import {randomLcg} from "d3-random";
import {carve} from "./carve.js";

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
  return maskToContours(grow(mask, -inset)).map((rings) =>
    rings.map((ring) => openRing(ring).map(([x, y]) => [x * sx, y * sy])),
  );
}

// Splitting works on a roughly traced outline rather than every step marching squares left:
// a thousand points make a thousand triangles to grow back, and the lobes come out the same.
const ROUGH_POINTS = 32;

// A feature as a polygon, so the regions can be measured against it.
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

// The outline for a lobe: the most points it may use, so long as it keeps off everything
// already placed.
//
// Up to the ceiling more points are wanted, but only while they earn their place. A corner
// that adds almost nothing to what the shape covers still shows up once the shape is cut into
// triangles: it becomes a splinter beside a proper one. So among the counts that clear, the
// fewest that covers within `gain` of the best is taken — four points when the fourth is worth
// having, three when it is not.
//
// Past the ceiling the reasoning turns around. Those points are being spent to escape a
// collision rather than to flatter the shape, so the first count that fits is taken and no
// more. The masks behind these regions are disjoint, so an overlap is only ever something
// simplification introduced, and every point added moves the outline back towards a boundary
// that cannot overlap — there is always some count that works.
function fewestPoints(ring, placed, {floor, ceiling, limit, tolerance, gain}) {
  const clears = (points) => overlapArea(points, placed) <= polygonArea(points) * tolerance;
  const fits = [];
  for (let count = floor; count <= ceiling; count++) {
    // Within the ceiling the corners are chosen for how much of the region they cover, which
    // is what the shape is for. Past it they are chosen by simplification, since those points
    // are being spent to dodge a neighbour and the count climbs out of reach of a search.
    const candidate = bestCover(ring, count);
    if (candidate.points.length < 3) continue;
    if (clears(candidate.points)) fits.push(candidate);
  }
  if (fits.length) {
    const most = Math.max(...fits.map((d) => d.covered));
    return fits.find((d) => d.covered >= most - gain).points;
  }

  let last = -1;
  let fallback = null;
  for (let count = ceiling + 1; count <= limit; count++) {
    const candidate = simplifyTo(ring, count);
    if (candidate.length < 3 || candidate.length === last) continue;
    last = candidate.length;
    if (!fallback) fallback = candidate;
    if (clears(candidate)) return candidate;
  }
  return fallback ?? simplifyTo(ring, ceiling);
}

// floor and ceiling are the fewest and the most points a shape may be drawn with, and within
// that range the most is taken. A shape that cannot clear its neighbours anywhere in it is
// given more, up to limit, and then only as few as it takes. solidity is
// how close to convex a lobe has to stay as a region is split into them: at 1 the lobes are
// strictly convex and there are many, and lower leaves fewer and looser. tolerance is the share
// of its own area a region may overlap before that counts as a collision. gain is how much
// more of a region a corner must cover to be worth taking; below it the plainer shape wins.
// slice is how wide a gap opens between the triangles a shape is cut into, as a fraction of
// the smaller side of the image; the shape's own outline is left alone. seam is the gap between
// one shape and the next, in the same units. It is set a little above slice because a shape has
// to give way to reach it and seldom reaches it exactly, so the two land at about the same
// distance on the page; asked for much more than this the shapes overshoot, collide somewhere
// else and the seam comes out narrower than asking for less. keep is how much of its own area a
// shape must hold on to while it gives way — too high and a crowded shape cannot retreat far
// enough to open the seam at all. speck is the smallest a shape may be, as a fraction of the
// whole image; anything under it is dropped rather than drawn. sliver is the same for a single
// triangle once a shape has been cut up, so a needle can be dropped without taking the shape it
// came from with it. thin is how fat a piece must be to be
// drawn at all, by the isoperimetric measure: 1 for a circle, about 0.6 for an equilateral
// triangle, and towards 0 as it becomes a splinter. bulk is how big a shape has to be, as a fraction of the
// image, before it is cut across the middle rather than nibbled at the edge: a neck at four
// tenths of a percent keeps the even pieces clipping gives it, while a veil at a quarter of
// the picture is divided first. quads is how often a piece comes off
// four-sided rather than as a triangle, and seed fixes which ones do, so the same photo gives
// the same picture twice.
//
// inset pulls every region edge in by that many mask pixels before it is traced.
export function faceShapes(
  regions,
  {
    width,
    height,
    floor = 3,
    ceiling = 4,
    limit = 24,
    solidity = 0.65,
    tolerance = 0.005,
    gain = 0.04,
    slice = 0.024,
    seam = 0.035,
    keep = 0.45,
    speck = 0.0015,
    sliver = 0.001,
    thin = 0.2,
    bulk = 0.05,
    quads = 0.25,
    seed = 42,
    inset = 0,
  } = {},
) {
  const random = randomLcg(seed);
  const features = [];
  const outlines = [];
  const contours = [];
  // Everything already down, which each new shape has to keep clear of.
  const placed = [];

  // The features go first: they are the smallest and they carry the likeness, so they keep
  // their shape and the regions around them give way.
  for (const [name, region] of Object.entries(regions)) {
    switch (region.type) {
      case "circle": {
        features.push({
          type: "circle",
          region: name,
          feature: true,
          cx: region.cx,
          cy: region.cy,
          radius: region.radius,
        });
        break;
      }
      case "triangle":
      case "polygon": {
        features.push({type: "polygon", region: name, feature: true, points: region.points});
        break;
      }
      case "ellipse": {
        // Every part the mask traces, not only the first: an ear is one part, a pair of
        // glasses is two lenses under a single label. A part comes back as its outline
        // followed by its holes, so the ring wanted is the first of each.
        const parts = contoursInImageSpace(region.mask, width, height).filter((rings) => rings?.[0]?.length >= 3);
        // Speckle in the mask traces as its own part and fits its own shape — a pair of
        // glasses came back as two lenses and a dot a pixel across. Anything this much smaller
        // than the biggest part of the same region is not a part of it.
        const biggest = Math.max(...parts.map((rings) => polygonArea(rings[0])), 0);
        for (const rings of parts) {
          const ring = rings[0];
          if (polygonArea(ring) < biggest * 0.05) continue;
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
            // A hollow shape is a ring of this width, not a disc: the lens is the frame and
            // the eye shows through it. Geometry rather than an instruction to a renderer.
            ...(region.hollow ? {thickness: Math.max(2, Math.min(ellipse.rx, ellipse.ry) * 0.8 * 0.22)} : null),
          });
        }
        break;
      }
    }
  }
  for (const shape of features) placed.push(featureOutline(shape));

  const parts = [];
  const lobes = [];
  const triangles = [];
  for (const [name, region] of Object.entries(regions)) {
    if (region.type !== "contour") continue;
    const traced = contoursInImageSpace(region.mask, width, height);
    for (const rings of traced) {
      if (rings[0].length >= 3) contours.push({type: "polygon", region: name, points: rings[0]});
    }
    const pulled = inset ? contoursInImageSpace(region.mask, width, height, inset) : traced;
    for (const rings of pulled) {
      const rough = rings.map((ring) => simplifyTo(ring, ROUGH_POINTS)).filter((ring) => ring.length >= 3);
      if (!rough.length) continue;
      // Each lobe stands on its own from here: a fall of hair is a plain shape even where the
      // head of hair it came from is not, so a handful of points describes it properly.
      for (const lobe of decompose(rough, {solidity})) {
        if (lobe.length < 3) continue;
        parts.push({name, ring: lobe, area: polygonArea(lobe)});
      }
    }
  }

  for (const part of parts) lobes.push({type: "polygon", region: part.name, points: part.ring});

  // Smallest first. Whoever goes first keeps the simplest shape and everyone after pays for it,
  // so the small regions are the ones to protect: fifteen points on a collar reads as fussy,
  // while the same fifteen are lost on a head of hair. It also leaves the largest region last,
  // with the most room to hide whatever error has accumulated by then.
  parts.sort((a, b) => a.area - b.area);

  for (const part of parts) {
    const polygon = fewestPoints(part.ring, placed, {floor, ceiling, limit, tolerance, gain});
    if (!polygon || polygon.length < 3) continue;
    placed.push(polygon);
    outlines.push({type: "polygon", region: part.name, feature: false, points: polygon});
  }

  // Adding corners cannot always keep two regions off each other, so whatever overlap is left
  // once every shape is down is taken out of the geometry: the edge each collision came in
  // through slides inward until the shapes clear. Done before the shapes are cut up, so the
  // triangles are cut from outlines that already fit together.
  const span = Math.min(width, height);
  // Kept so the dev page can show where each shape stood before it gave way, which is the only
  // way to tell a shape that was placed badly from one the separation pass pushed out of place.
  const placements = outlines.map((outline) => ({...outline, points: outline.points.map((p) => [...p])}));

  // Corners are settled before the shapes are pulled apart, not after. A corner standing almost
  // in line with its neighbours would become a needle of a triangle; a corner that earns its
  // keep only by adding a needle goes the same way, so the shape comes out whole — one clean
  // triangle rather than a good one with a splinter beside it.
  //
  // Dropping a corner moves the outline that was left of it, and a corner that pointed inwards
  // lets the shape out into the space beside it, so doing this after the seams were opened
  // closes them again: a neck losing its fourth corner came back to within 1.4px of the hair
  // where a 16.3px seam had just been made. Separation has to see the shape that will be drawn.
  // Twice, because the two steps undo one another in both directions: dropping a corner closes
  // a seam, and moving an edge to open a seam can leave a corner that was fine before standing
  // almost in line with its new neighbours. The second round settles what the first disturbed,
  // and a third was measured to change nothing: what survives two rounds is a splinter whose
  // corners the triangles beside it also use, which no corner can be dropped to remove.
  for (let round = 0; round < 2; round++) {
    for (const outline of outlines) {
      const pruned = prune(outline.points, (slice * span) / 2);
      outline.points = withoutNeedles(pruned, sliver * width * height, slice * span);
    }
    const separated = separate(
      outlines.map((outline) => outline.points),
      {fixed: placed.slice(0, features.length), gap: seam * span, floor: keep},
    );
    outlines.forEach((outline, i) => (outline.points = separated[i]));
  }

  // The shapes too small to be worth drawing, dropped in one place at the end rather than
  // wherever they might arise. Splitting a region leaves crumbs, giving way to a neighbour
  // wears a shape down, and pruning a corner takes a little more; a shape judged before any of
  // those has not finished changing size, and the one that slipped through was measured at its
  // placed size and drawn at two thirds of it.
  const kept = outlines.filter((outline) => polygonArea(outline.points) >= speck * width * height);
  outlines.length = 0;
  outlines.push(...kept);

  for (const outline of outlines) {
    // Taken apart one piece at a time: the largest trapezoid that can be freed along a single
    // chord, or a triangle when no trapezoid can. A trapezoid costs the shape two corners and a
    // triangle one, so the quiet four-sided pieces come off first and the triangles are left for
    // the corners nothing else could cover.
    const pieces = carve(outline.points, {random, quads, least: bulk * width * height}) ?? [];
    for (const piece of pieces) {
      const points = openEdges(piece.points, piece.cuts, slice * span);
      // A needle that survived losing its corner is one whose corners the neighbouring
      // pieces also use, so there is nothing to drop but the piece itself.
      //
      // Two measures, because a splinter can pass either one. Area misses a wedge that runs
      // the length of the shape: two of the veil's came out 27px and 49px wide across sides
      // of 389px and 571px, which is area enough and still reads as a crack. Fatness catches
      // those — they measured 0.11 and 0.13 where every other piece was 0.34 or better.
      if (polygonArea(points) < sliver * width * height) continue;
      if (compactness(points) < thin) continue;
      triangles.push({type: "polygon", region: outline.region, feature: false, points});
    }
  }

  // Painted largest first, so the small shapes sit on top of the big ones behind them.
  outlines.reverse();
  placements.reverse();

  const landmarkFeatures = features.filter((shape) => shape.type !== "ellipse");
  return {
    lobes: [...lobes, ...features],
    placements: [...placements, ...features],
    triangles: [...triangles, ...features],
    shapes: [...outlines, ...features],
    contours: [...contours, ...landmarkFeatures],
  };
}
