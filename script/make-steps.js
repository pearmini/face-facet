// Bakes the one worked example the "How it works" page walks through.
//
//   node script/make-steps.js [fixture]
//
// The page shows six steps and five of them are geometry, so the geometry is baked here rather
// than computed in the browser: `facePieces` is fast but it is the library, and a page that only
// explains the library should not have to load it to draw a picture of itself. What ships is a
// few kilobytes of coordinates.
//
// `portraitPair`, and the choice is not aesthetic. It is the only photograph in test/images
// whose licence is recorded — Pexels, free to use, see test/images/SOURCES.md — and step one is
// the photograph. Every other fixture predates that file with its provenance unrecorded, which
// is fine for a test folder and not fine for a public page.

import {readFileSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {facePieces} from "../src/shapes.js";
import {simplifyTo} from "../src/simplify.js";
import {polygonArea} from "../src/polygon.js";
import {toRecord} from "../app/src/lib/record.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// The fixture is an argument so that trying another one is one word rather than an edit, and it
// is checked because the first card is a photograph this script does not write. `app/src/assets`
// holds `pair.jpg` and nothing else, so baking a different fixture would publish one person's
// photograph over another person's geometry and say nothing about it. Pointing it elsewhere
// means copying that fixture's image in and recording its licence in test/images/SOURCES.md
// first — which is the work, not this line.
const PHOTOGRAPHED = "portraitPair";
const name = process.argv[2] ?? PHOTOGRAPHED;
if (name !== PHOTOGRAPHED) {
  console.error(
    `make-steps: the page's first card is app/src/assets/pair.jpg, which is ${PHOTOGRAPHED}.\n` +
      `Baking ${name} would show that photograph above ${name}'s geometry.\n` +
      `To change the worked example: copy the new fixture's image into app/src/assets, record\n` +
      `its licence in test/images/SOURCES.md, point AboutPage.jsx at it, and update PHOTOGRAPHED.`,
  );
  process.exit(1);
}
const outline = JSON.parse(readFileSync(join(root, "test/fixtures", `${name}.outline.json`), "utf8"));
const options = outline.options ?? {};

const {pieces, stages} = facePieces(outline, options);

// The same half-pixel the stored pieces use, for the same reason: these are drawn a few hundred
// pixels across and finer precision is bytes nobody can see. `toRecord` does it for the pieces;
// the two outline steps are not pieces and are rounded here.
const point = (v) => Math.round(v * 2) / 2;
const round = (v) => Math.round(v * 1000) / 1000;

// Every shape of the stage, not only the polygons. The irises, the lenses, the nose and the
// mouth arrive as circles and ellipses with no `points` at all, and dropping them left the first
// two steps showing a head with no face in it — which reads as a mistake rather than as a stage.
const outlined = (list) =>
  list
    .filter((shape) => shape.points?.length >= 3 || shape.type === "circle" || shape.type === "ellipse")
    .map((shape) => {
      const out = {type: shape.type, region: shape.region};
      if (shape.feature) out.feature = true;
      if (shape.points) out.points = shape.points.map(([x, y]) => [point(x), point(y)]);
      for (const key of ["cx", "cy", "rx", "ry", "radius", "rotate", "thickness"]) {
        if (shape[key] !== undefined) out[key] = round(shape[key]);
      }
      return out;
    });

// The segmentation step, drawn from the rings the tracer kept rather than from the mask itself.
//
// The mask is megabytes of per-pixel labels and is thrown away in the browser the moment it has
// been traced — it is the one thing on this page that genuinely cannot be shipped. Its edge can:
// a filled silhouette of each traced region is the same picture at this size, and it is the
// picture the rest of the pipeline actually works from, which is the more honest thing to show.
//
// Holes are kept. The face is a hole in the hair, and that void is the whole reason the finished
// portrait reads as a face at all, so a part is emitted as its outer ring followed by its own
// holes and the page draws it with `fill-rule: evenodd`.
const SEGMENT_SCALE = 8; // one kept point per this many traced ones
const SEGMENT_LEAST = 12;
const SEGMENT_MOST = 140;

// Traced at the model's own resolution, so lifted into image space the same way `shapes.js`
// does it. On this fixture the mask happens to be the size of the image and the scale is 1; it
// is done anyway, because that is a property of this photograph and not of the format.
const lift = (parts, mask) => {
  const sx = outline.width / mask.width;
  const sy = outline.height / mask.height;
  return parts.map((rings) => rings.map((ring) => ring.map(([x, y]) => [x * sx, y * sy])));
};

// Whole pixels and a few dozen points a ring. These silhouettes are drawn a few hundred pixels
// across, where half-pixel precision is bytes nobody can see: kept at full detail the file was
// 118KB against the 10KB everything else costs, for a picture the eye cannot tell apart.
const reduce = (ring) => {
  const count = Math.max(SEGMENT_LEAST, Math.min(SEGMENT_MOST, Math.round(ring.length / SEGMENT_SCALE)));
  const kept = ring.length > count ? simplifyTo(ring, count) : ring;
  return kept.map(([x, y]) => [Math.round(x), Math.round(y)]);
};

// Speckle in a mask traces as its own part — `shapes.js` found a pair of glasses coming back
// as two lenses and a dot a pixel across — and it drops anything this much smaller than the
// biggest part of the same region. The same bar here, so the two cards cannot show a part the
// pipeline threw away. Measured before the ring is reduced, on the ring as traced.
//
// Ellipse regions only, which is the only place `shapes.js` applies it. A contour's parts are
// all kept there and weeded much later, by area against the whole picture, after simplifying
// and separating have changed what they are worth. Applied to contours here as well it took
// the hair from fourteen parts to one, which is a different picture and not a truer one.
const SPECKLE = 0.05;

const masks = outline.regions
  .filter((region) => region.rings?.length && region.mask)
  .map((region) => {
    // The pulled-in tracing where there was an inset, and the outline as traced where there was
    // not, exactly as `shapes.js` chooses between them. Reading `rings` unconditionally would
    // have put the as-traced edge in these two cards and the pulled-in one in the card after,
    // which is the one pair on the page claimed to be the same outline at two levels of detail.
    //
    // Contours only, because that is the only branch of `shapes.js` that looks at `pulled` —
    // its ellipse branch reads `rings` whatever the inset. An ear drawn from its pulled-in
    // tracing here and from its as-traced one in the card after would be exactly the drift
    // this is meant to prevent, pointing the other way.
    const traced = region.type === "contour" ? (region.pulled ?? region.rings) : region.rings;
    const parts = lift(traced, region.mask).filter((rings) => rings[0]?.length >= 3);
    const floor = region.type === "ellipse" ? Math.max(...parts.map((rings) => polygonArea(rings[0])), 0) * SPECKLE : 0;
    return {
      region: region.name,
      // A part whose outer ring is under three points cannot be filled, before or after the
      // reduction. `shapes.js` drops those too, at `rings?.[0]?.length >= 3`.
      parts: parts
        .filter((rings) => polygonArea(rings[0]) >= floor)
        .map((rings) => rings.map(reduce).filter((ring) => ring.length >= 3))
        .filter((rings) => rings[0]?.length >= 3),
    };
  })
  .filter((entry) => entry.parts.length);

const record = toRecord({
  width: outline.width,
  height: outline.height,
  inset: outline.inset,
  options,
  pieces,
  outlines: null,
});

// Reported on the command line, not shipped. These were read by the page's captions until the
// captions went; they are kept because they are what tells you at a glance whether a rebake
// moved anything, and that is worth a line of output even though no byte of it reaches the app.
// `traced` is the regions that are actually cut up — the eyes, noses and mouths arrive as
// themselves and pass through as one lobe each, so counting them would overstate the splitting.
const body = stages.lobes.filter((lobe) => !lobe.feature);

// Every number the outlines carry, counted by walking them, because the page contrasts that
// figure against the pieces and a guess at it was wrong by two orders of magnitude. A traced
// region is a run of half-pixel coordinates around its edge, so there are tens of thousands.
let coordinates = 0;
const walk = (value) => {
  if (typeof value === "number") coordinates++;
  else if (Array.isArray(value)) value.forEach(walk);
  else if (value && typeof value === "object") Object.values(value).forEach(walk);
};
walk(outline.regions);
const counts = {
  regions: outline.regions.length,
  coordinates,
  traced: new Set(body.map((lobe) => lobe.region)).size,
  tracedLobes: body.length,
  maskParts: masks.reduce((n, entry) => n + entry.parts.length, 0),
  lobes: stages.lobes.length,
  shapes: stages.shapes.length,
};

const steps = {
  fixture: name,
  width: record.width,
  height: record.height,
  // Three stages, one per card that is not the photograph: the traced regions (drawn filled and
  // then stroked, for two cards), the lobes they split into, and the finished pieces.
  //
  // `stages.shapes` is deliberately not among them. The page showed it for one commit and now
  // draws the lobes instead — the lobes are the simplified outline the card is named for — and
  // it was still being written out afterwards, two kilobytes of the file for nothing to read.
  masks,
  lobes: outlined(stages.lobes),
  pieces: record.pieces,
  paletteDomain: record.palette_domain,
};

const text = `${JSON.stringify(steps)}\n`;
writeFileSync(join(root, "app/src/steps.json"), text);
// Every number `counts` holds, so none of them is computed and then dropped on the floor: this
// line is the only place they are read, and it is what says at a glance whether a rebake moved
// anything.
console.log(
  `app/src/steps.json  ${name}  ${(text.length / 1024).toFixed(1)} KB\n` +
    Object.entries(counts)
      .map(([key, value]) => `  ${key.padEnd(12)}${value}`)
      .join("\n") +
    `\n  ${"pieces".padEnd(12)}${steps.pieces.length}`,
);
