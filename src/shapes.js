import {fitEllipse} from "./ellipse.js";
import {pairLenses} from "./lenses.js";
import {decompose} from "./decompose.js";
import {overlapArea, polygonArea} from "./polygon.js";
import {bestCover} from "./cover.js";
import {separate} from "./separate.js";
import {prune, simplifyTo} from "./simplify.js";
import {openEdges, withoutNeedles} from "./triangulate.js";
import {randomLcg} from "d3-random";
import {carve, trimNeedles} from "./carve.js";

// The rings were traced at the model's own resolution, so they are lifted into image space
// before anything is fitted to them: a rotated ellipse cannot be scaled after the fact.
function inImageSpace(parts, mask, width, height) {
  const sx = width / mask.width;
  const sy = height / mask.height;
  return parts.map((rings) => rings.map((ring) => ring.map(([x, y]) => [x * sx, y * sy])));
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

// The numbers a face is cut up with. Fixed, and deliberately not options.
//
// They were options, all thirteen, and in the whole life of this repository not one caller ever
// set one: not the app, not the eleven cases, not a script, not a fixture. They read as choices
// and behaved as constants, which asked every reader of the API to decide something they have no
// way to decide — what 0.65 solidity does to a face they have not seen. Frozen, so that reading
// them is all anybody does to them.
//
// `inset` is not among them, and used not to be true of this list: it was listed here for the
// sake of one place to read, but it is counted in mask pixels and spent during tracing, so
// passing it to `facePieces` did nothing at all. It is an argument to `traceFace` now, which is
// the only function that can act on it.
export const GEOMETRY = Object.freeze({
  floor: 3,
  ceiling: 4,
  limit: 24,
  solidity: 0.65,
  tolerance: 0.005,
  gain: 0.04,
  slice: 0.024,
  seam: 0.035,
  keep: 0.45,
  speck: 0.002,
  sliver: 0.001,
  bulk: 0.05,
  trapezoids: 0.25,
});

// The one option, because it is the only one a caller has a reason to turn: the same face
// arranged differently. It fixes which pieces come off four-sided, so the same photograph gives
// the same picture twice.
//
// Its own object rather than a fourteenth key above, so that `changedOptions` in the app cannot
// record a number nobody can pass as though the portrait depended on it.
export const DEFAULTS = Object.freeze({seed: 42});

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
// whole image; anything under it is dropped rather than drawn. It was 0.0015 and is 0.002
// because a shape of 0.153% cleared the old figure by a fiftieth and was drawn as a horn off the
// side of a neck, reported as wrong: a shape that small carves into one piece, so nothing
// downstream cuts it up or merges it away, and the only place to refuse it is here, before any
// of that. sliver is the same for a single
// triangle once a shape has been cut up, so a needle can be dropped without taking the shape it
// came from with it. bulk is how big a shape has to be, as a fraction of the
// image, before it is cut across the middle rather than nibbled at the edge: a neck at four
// tenths of a percent keeps the even pieces clipping gives it, while a veil at a quarter of
// the picture is divided first. trapezoids is how often a piece comes off
// four-sided rather than as a triangle; which ones do is the seed's business, above.
//
//
// `traced` is what `traceFace` hands back as `outlines`: the regions as plain geometry,
// carrying the size of the image they were traced from. Nothing here touches a mask or a
// photograph, so the same `outlines` always gives the same picture, on any machine.
export function facePieces(traced, options = {}) {
  // A destructuring default, not a spread over the defaults, and the difference bites where
  // nobody looks: `{...DEFAULTS, ...{seed: undefined}}` copies the undefined across, so an option
  // a caller merely mentioned beats the default it meant to keep. `randomLcg(undefined)` then
  // seeds itself from `Math.random()`, and eight of the ten test portraits came out differently
  // from one run to the next. A default in the destructure applies on `undefined` by definition,
  // so the hazard is gone by construction. Do not rewrite this as a spread.
  const {seed = DEFAULTS.seed} = options;
  // Anything else a caller passes is ignored rather than refused. A stored portrait replays
  // through `row.options`, a column nothing can stop from holding a key this version dropped,
  // and refusing it would turn an old row into a dead page over a number that was its default
  // anyway. `test/replay.test.js` asserts the ignoring rather than leaving it a claim.
  const {floor, ceiling, limit, solidity, tolerance, gain, slice, seam, keep, speck, sliver, bulk, trapezoids} =
    GEOMETRY;
  const {width, height} = traced;
  // Before anything is fitted: one lens per eye, for every face wearing glasses. The segmenter
  // labels glasses rather than lenses, so what it hands over is however many blobs survived —
  // see src/lenses.js. Regions in, regions out, and a face whose glasses came out right is
  // handed back untouched.
  const regions = pairLenses(traced.regions, {width, height});
  const random = randomLcg(seed);
  // Why the separation pass left anything crossing, for the dev page to print.
  const notes = [];
  const features = [];
  const outlines = [];
  const contours = [];
  // Everything already down, which each new shape has to keep clear of.
  const placed = [];

  // The features go first: they are the smallest and they carry the likeness, so they keep
  // their shape and the regions around them give way.
  for (const region of regions) {
    const name = region.name;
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
        const parts = inImageSpace(region.rings, region.mask, width, height).filter((rings) => rings?.[0]?.length >= 3);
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
  const pieces = [];
  for (const region of regions) {
    if (region.type !== "contour") continue;
    const name = region.name;
    const asTraced = inImageSpace(region.rings, region.mask, width, height);
    for (const part of asTraced) {
      if (part[0].length >= 3) contours.push({type: "polygon", region: name, points: part[0]});
    }
    // The pulled-in tracing where there was an inset, and the outline as traced where there
    // was not: at nought the two are the same tracing.
    const pulled = region.pulled ? inImageSpace(region.pulled, region.mask, width, height) : asTraced;
    for (const rings of pulled) {
      const rough = rings.map((ring) => simplifyTo(ring, ROUGH_POINTS)).filter((ring) => ring.length >= 3);
      if (!rough.length) continue;
      // Each lobe stands on its own from here: a fall of hair is a plain shape even where the
      // head of hair it came from is not, so a handful of points describes it properly.
      for (const lobe of decompose(rough, {solidity, hole: speck * width * height})) {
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
    // Numbered as it is placed, and the number sticks. Several shapes share a region — a head of
    // hair comes apart into lobes, all of them called hair — so the region does not say which
    // shape a piece was cut from, and without that the pieces cannot be checked against the
    // outline they came from.
    outlines.push({type: "polygon", region: part.name, feature: false, id: outlines.length, points: polygon});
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
  // The size each shape was placed at, so the area floor means the same thing in both rounds.
  const placedArea = outlines.map((outline) => polygonArea(outline.points));

  for (let round = 0; round < 2; round++) {
    outlines.forEach((outline, i) => {
      // The same floor the separation pass keeps, against the same size it keeps it against, so
      // that between them the two cannot take more of a shape than either is allowed to.
      // Named for what it is, and not `floor`: that option is a count of corners, and a second
      // meaning for the word inside the loop that uses both is a trap worth not setting.
      const least = placedArea[i] * keep;
      const pruned = prune(outline.points, (slice * span) / 2, least);
      outline.points = withoutNeedles(pruned, sliver * width * height, slice * span, least);
    });
    const separated = separate(
      outlines.map((outline) => outline.points),
      {fixed: placed.slice(0, features.length), gap: seam * span, floor: keep, notes, start: placedArea},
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
    const carved =
      carve(outline.points, {
        random,
        trapezoids,
        least: bulk * width * height,
        smallest: sliver * width * height,
        gap: slice * span,
      }) ?? [];
    for (const raw of carved) {
      // The needles off first, then the gap: both change what is drawn rather than what was
      // cut, and a needle judged after the gap is judged at a width the gap gave it.
      const piece = trimNeedles(raw);
      const points = openEdges(piece.points, piece.cuts, slice * span);
      // Which of the piece's edges are chords the carving made, and which it inherited from the
      // shape's own outline. The gap is opened along the chords and nowhere else, so this is
      // what tells a seam between two pieces from a piece's own silhouette — and a renderer
      // that wants to draw the two differently needs it as much as a test that checks them.
      pieces.push({
        type: "polygon",
        region: outline.region,
        feature: false,
        shape: outline.id,
        cuts: piece.cuts,
        points,
      });
    }
  }

  // Painted largest first, so the small shapes sit on top of the big ones behind them.
  outlines.reverse();
  placements.reverse();

  const landmarkFeatures = features.filter((shape) => shape.type !== "ellipse");
  return {
    // What you draw, in paint order: the face broken into pieces, then the features on top.
    pieces: [...pieces, ...features],
    notes,
    // The geometry on the way to `pieces`, for a dev view or for reading a report. Nothing here
    // is needed to draw the picture.
    stages: {
      shapes: [...outlines, ...features],
      lobes: [...lobes, ...features],
      placements: [...placements, ...features],
      contours: [...contours, ...landmarkFeatures],
    },
  };
}
