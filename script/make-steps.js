// Bakes the one worked example the "How it works" page walks through.
//
//   node script/make-steps.js [fixture]
//
// The page shows five steps and four of them are geometry, so the geometry is baked here rather
// than computed in the browser: `facePieces` is fast but it is the library, and a page that only
// explains the library should not have to load it to draw a picture of itself. What ships is a
// few kilobytes of coordinates.
//
// `portraitPair` by default, and the choice is not aesthetic. It is the only photograph in
// test/images whose licence is recorded — Pexels, free to use, see test/images/SOURCES.md — and
// step one is the photograph. Every other fixture predates that file with its provenance
// unrecorded, which is fine for a test folder and not fine for a public page.

import {readFileSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {facePieces} from "../src/shapes.js";
import {simplifyTo} from "../src/simplify.js";
import {toRecord} from "../app/src/lib/record.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const name = process.argv[2] ?? "portraitPair";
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

const masks = outline.regions
  .filter((region) => region.rings?.length && region.mask)
  .map((region) => ({
    region: region.name,
    // A part whose outer ring is under three points cannot be filled. `shapes.js` drops those
    // too, at `rings?.[0]?.length >= 3`, and for the same reason.
    parts: lift(region.rings, region.mask)
      .map((rings) => rings.map(reduce))
      .filter((rings) => rings[0]?.length >= 3),
  }))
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
  // Named for what the step shows, not for the stage it came from: `placements` and `shapes` are
  // two stages of one idea on this page — a lobe becomes a few corners, and then those corners
  // give way to open a seam — and the page merges them into one picture.
  masks,
  lobes: outlined(stages.lobes),
  shapes: outlined(stages.shapes),
  pieces: record.pieces,
  paletteDomain: record.palette_domain,
};

const text = `${JSON.stringify(steps)}\n`;
writeFileSync(join(root, "app/src/steps.json"), text);
console.log(
  `app/src/steps.json     ${name}  ${counts.coordinates} coordinates, ${counts.maskParts} mask parts, ${counts.regions} regions, ${counts.traced} traced, ${steps.lobes.length} lobes, ${steps.shapes.length} shapes, ` +
    `${steps.pieces.length} pieces  ${(text.length / 1024).toFixed(1)} KB`,
);
