import {fitEllipse} from "./ellipse.js";
import {polygonArea} from "./polygon.js";

/**
 * One lens per eye, for every face wearing glasses.
 *
 * The segmenter labels glasses, not lenses. What comes out of it is a mask, and what the mask
 * traces to is however many connected blobs happen to have survived — so a pair of glasses has
 * been drawn as one shape, as three, and as none. Four of the first seven reports that had
 * glasses in them got the wrong number; one of them said, in full, "three circles".
 *
 * The two ways it goes wrong are opposite and both common:
 *
 *   - hair crossing a lens cuts its blob in two, and each half is fitted its own ellipse, so a
 *     small circle and a medium circle sit where one lens belongs;
 *   - a turned head, or the opening that shaves the temples off, leaves a lens too thin to
 *     survive, and that eye gets nothing at all.
 *
 * Neither can be settled by looking at the blobs alone: a fragment of a lens and a sliver of
 * hair are both small, both near the eye, and the sliver is sometimes the nearer of the two.
 * What settles it is the iris. The landmarker finds it whether or not the segmenter made sense
 * of the glasses, it is already in the traced outlines as a circle, and a lens is the thing
 * around an eye. So each eye claims its own lens, and a blob no eye claims is not a lens.
 *
 * This works on the traced outlines rather than on the masks, which is what makes it testable:
 * a report sends the outlines and no photograph, so a mask-level fix could never be checked
 * against the pictures people actually complained about, and this one is checked against all
 * three of them.
 */

// How far from the iris a blob can be and still be part of that eye's lens, as a fraction of the
// distance between the two irises.
//
// Measured against the eye spacing rather than against the iris radius, though the radius is
// right there and was the obvious choice. `irisRadius` (src/regions.js) is the distance from the
// iris centre to the iris ring, and it collapses when an eye is turned away or half shut:
// portraitFleece has 9.1 on one eye and 4.3 on the other, a 2.1x swing on one face. A threshold
// in those units means something different for each eye of the same person. The spacing between
// the eyes is stable, shrinks with a turned head exactly as the lenses do, and is already in the
// outlines.
//
// Only consulted when no blob contains the iris outright — the case where the hair cut the lens
// in two exactly where the eye is, leaving the iris in the gap. The two halves of the split lens
// in the reports sit at 0.05 and 0.16 of the eye spacing; another person's frames, in the
// two-face report, sit past 2. This is a backstop against strays, not the discriminator: what
// decides a close call is which eye is nearer.
const NEAR = 0.6;

// A blob is only a lens-in-waiting if an eye wants it. Centre-to-centre distance cannot tell a
// fragment of a lens from a sliver of hair — in the reported cases the sliver lies between the
// two fragments — so the distance measured is to the nearest point of the blob.
function nearestDistance(ring, x, y) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dy = by - ay;
    const length = dx * dx + dy * dy;
    // A degenerate segment is just its own endpoint.
    const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
    const px = ax + t * dx;
    const py = ay + t * dy;
    const distance = Math.hypot(x - px, y - py);
    if (distance < best) best = distance;
  }
  return best;
}

function contains(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// An ellipse as a ring, so a lens this module worked out is the same kind of thing as a lens the
// mask traced: `faceShapes` fits every ellipse region from its ring and knows nothing about
// where the ring came from. Fitting this one back gives the ellipse it was drawn from, so
// nothing is lost by the round trip.
// Whether a fitted ellipse could be a lens.
//
// Needed because "near the eye" is not enough on its own. In one of the reports a streak of hair
// 31px wide and 130px tall ran down the cheek, touching the lens beside it — no gap at all, so
// nothing about where the blobs sat could tell it from a lens cut in two by a fringe. What tells
// them apart is the shape of what they make together: two halves of a lens rejoin into a lens,
// a lens and a streak make a 4:1 smear longer than the face is wide between the eyes.
//
// Both bounds are loose, and both are measured off the fixtures rather than guessed. Every lens
// the pipeline gets right fits inside them with room to spare, and every wrong one is outside
// at least one:
//
//                                      longest:shortest   longest / eye spacing
//   a lens, on its own                   1.06 - 1.67           0.36 - 0.77
//   two halves of a cut lens, rejoined   2.20                  0.63
//   the streak of hair, on its own       4.14                  0.62
//   that streak taken for a lens half    3.33 - 3.76           1.18 - 1.33
//   one eye's lens plus the other's      2.16 - 2.23           0.91 - 1.28
//
// So neither bound is redundant: the streak is caught by its shape alone and not by its size,
// and two lenses taken for one are caught by their size and not by their shape.
//
// There is a floor as well, because `shapes.js` can no longer supply one. Its speck guard drops
// a part smaller than a twentieth of the biggest part of the same region, and now that a lens
// region holds a single part that compares a blob against itself and always passes. So a few
// pixels of noise beside a bare eye would be accepted as that eye's lens, drawn as a dot, and
// would stop the real lens opposite being mirrored across. The smallest true lens measured here
// is 0.36 of the eye spacing, and the smallest half of a cut one is 0.21.
const LONGEST = 3;
const WIDEST = 0.85;
const SMALLEST = 0.1;
function lensLike({rx, ry}, span) {
  const major = Math.max(rx, ry);
  const minor = Math.min(rx, ry);
  if (!(minor > 0)) return false;
  return major / minor <= LONGEST && major <= WIDEST * span && major >= SMALLEST * span;
}

const RING_POINTS = 64;
function ellipseRing({cx, cy, rx, ry, rotate}) {
  const cos = Math.cos(rotate);
  const sin = Math.sin(rotate);
  const ring = [];
  for (let i = 0; i < RING_POINTS; i++) {
    const a = (i / RING_POINTS) * 2 * Math.PI;
    const x = rx * Math.cos(a);
    const y = ry * Math.sin(a);
    ring.push([cx + x * cos - y * sin, cy + x * sin + y * cos]);
  }
  return ring;
}

// `leftIris` is the face's own left and `leftGlass` is the left of the picture, so the two names
// point opposite ways and pairing them by name swaps the lenses. Everything here goes by
// position: eyes left to right, lens regions left to right, zipped.
function faceOf(name) {
  const at = name.indexOf("#");
  return at === -1 ? "" : name.slice(at);
}

/**
 * Rewrite the lens regions of `regions` so every face with glasses has exactly two.
 *
 * Pure, and shaped like the thing it is given: regions in, regions out, geometry untouched
 * everywhere it is already right.
 */
export function pairLenses(regions, {width, height}) {
  const faces = new Set(regions.map((region) => faceOf(region.name)));
  const replaced = new Map();

  for (const face of faces) {
    const mine = regions.filter((region) => faceOf(region.name) === face);
    const irises = mine.filter((region) => region.type === "circle").sort((a, b) => a.cx - b.cx);
    // `leftGlass` is the left half of the split mask, so name order is already left to right.
    const lensRegions = mine.filter((region) => region.type === "ellipse" && region.hollow);
    // No glasses, or a face the landmarker gave no irises — which it does when the iris
    // connections are missing. Nothing to anchor to, so nothing is changed: a wrong number of
    // lenses is better than a lens invented out of nothing.
    if (!lensRegions.length || irises.length !== 2) continue;

    // The rings are in mask space and the irises in image space, so one of them has to move.
    const mask = lensRegions[0].mask;
    const sx = mask.width / width;
    const sy = mask.height / height;
    const eyes = irises.map((iris) => ({x: iris.cx * sx, y: iris.cy * sy}));
    // The yardstick, and the axis a missing lens is mirrored across.
    const span = Math.hypot(eyes[1].x - eyes[0].x, eyes[1].y - eyes[0].y);
    // Two irises in the same place is not a face. Nothing to measure against and nothing to
    // mirror across, so leave the region alone rather than divide by it.
    if (!(span > 1e-6)) continue;

    // Every blob of every lens region of this face, pooled: which region a blob was filed under
    // is an accident of where the bridge fell, and a lens that straddled it arrives as two.
    const parts = [];
    for (const region of lensRegions) for (const rings of region.rings ?? []) parts.push(rings);

    const claims = eyes.map(() => []);
    const taken = new Set();
    const settled = eyes.map(() => false);

    // An eye inside a blob owns it outright. This has to be settled for every eye before any
    // eye reaches for a blob it is merely near, or a sliver lying between two faces' eyes is
    // swallowed by the first eye that looks.
    eyes.forEach((eye, i) => {
      parts.forEach((rings, p) => {
        if (contains(rings[0], eye.x, eye.y)) {
          claims[i].push(rings);
          taken.add(p);
          settled[i] = true;
        }
      });
    });

    // Then what is left goes to the eye it is nearest, if that eye still has nothing. This is
    // the hair-cut-the-lens-in-two case, and the only one where a lens is assembled from more
    // than one blob.
    //
    // Walked blob by blob rather than eye by eye, so the nearest eye wins outright and the
    // answer does not depend on which eye was looked at first. An eye that already found a blob
    // around itself takes nothing more: whatever is left beside it is a crumb off its own rim or
    // somebody else's hair, and in the report where a streak of hair ran down the cheek it is
    // what kept the streak out of the other eye's lens.
    parts.forEach((rings, p) => {
      if (taken.has(p)) return;
      let nearest = -1;
      let best = Infinity;
      eyes.forEach((eye, i) => {
        const distance = nearestDistance(rings[0], eye.x, eye.y);
        if (distance < best) {
          best = distance;
          nearest = i;
        }
      });
      if (nearest === -1 || settled[nearest] || best > NEAR * span) return;
      claims[nearest].push(rings);
      taken.add(p);
    });

    // What every eye ended up with. A blob no eye claimed is dropped here by never being named.
    const lenses = claims.map((claimed) => {
      if (!claimed.length) return null;
      // Biggest first, because the biggest blob an eye claimed is the likeliest to be its lens
      // and the others are judged by whether they improve on it.
      const order = [...claimed].sort((a, b) => Math.abs(polygonArea(b[0])) - Math.abs(polygonArea(a[0])));
      // The first blob that is lens-shaped on its own, not merely the biggest. Giving up on the
      // eye when the biggest one fails would throw away a perfectly good rim underneath it — a
      // fringe lying across both lenses is bigger than either, and would have left a face in
      // glasses wearing none.
      const seed = order.findIndex((rings) => lensLike(fitEllipse(rings[0]), span));
      if (seed === -1) return null;
      // Then the rest, kept only while the fit still looks like a lens. This is what separates
      // the two halves of a lens the hair cut through — which rejoin into a lens — from a lens
      // and a streak of hair beside it, which do not.
      const kept = [order[seed]];
      let ellipse = null;
      for (const rings of order.filter((_, i) => i !== seed)) {
        // The fit is over all the points at once rather than over a merged polygon:
        // `fitEllipse` reads second moments, so the spread of the pieces is the spread of the
        // lens, and two half-rims give back the rim they were cut from.
        const grown = fitEllipse([...kept, rings].flatMap((part) => part[0]));
        if (!lensLike(grown, span)) continue;
        kept.push(rings);
        ellipse = grown;
      }
      // One blob, kept exactly as the mask traced it — holes and all. A face whose glasses came
      // out right is not redrawn, so its picture does not move.
      if (kept.length === 1) return {rings: kept[0], ellipse: null};
      return {rings: [ellipseRing(ellipse)], ellipse};
    });

    // An eye with nothing, beside an eye with a lens, wears the other lens. The landmarker still
    // knows where that eye is, which is the whole reason this is possible — and a face in
    // glasses with one lens reads as a mistake in a way that a slightly wrong lens does not.
    //
    // Nothing is invented when neither eye has one: a face not wearing glasses must not grow a
    // pair out of a stray blob.
    for (let i = 0; i < lenses.length; i++) {
      if (lenses[i]) continue;
      const j = lenses.findIndex((lens) => lens);
      if (j === -1) continue;
      const from = lenses[j].ellipse ?? fitEllipse(lenses[j].rings[0]);
      // Reflected across the line halfway between the eyes, which is the one mirror that takes
      // the eye that has a lens onto the eye that does not. A face is near enough symmetric
      // about it, and unlike flipping a sign it still holds when the head is tilted.
      //
      // The lens is reflected where it sits rather than planted on the iris, because a lens is
      // not centred on its eye: it sits out towards the ear by a few millimetres, and the
      // mirror of that is a few millimetres out towards the other ear.
      const ux = (eyes[j].x - eyes[i].x) / span;
      const uy = (eyes[j].y - eyes[i].y) / span;
      const mx = (eyes[0].x + eyes[1].x) / 2;
      const my = (eyes[0].y + eyes[1].y) / 2;
      const along = (from.cx - mx) * ux + (from.cy - my) * uy;
      // An ellipse's rotation is the same half-turn either way, so reflecting the angle about
      // the mirror line is `2 * (angle of the line) - rotate`, with the quarter-turn dropped.
      lenses[i] = {
        rings: [
          ellipseRing({
            cx: from.cx - 2 * along * ux,
            cy: from.cy - 2 * along * uy,
            rx: from.rx,
            ry: from.ry,
            rotate: 2 * Math.atan2(uy, ux) - from.rotate,
          }),
        ],
        ellipse: null,
      };
    }

    // Back into regions, left to right into left-to-right. A face always ends with as many lens
    // regions as it started with, so nothing downstream sees a region appear or vanish.
    lensRegions.forEach((region, i) => {
      const lens = lenses[i];
      replaced.set(region, {...region, rings: lens ? [lens.rings] : []});
    });
  }

  return regions.map((region) => replaced.get(region) ?? region);
}
