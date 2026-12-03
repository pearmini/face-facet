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

const record = toRecord({
  width: outline.width,
  height: outline.height,
  inset: outline.inset,
  options,
  pieces,
  outlines: null,
});

// Counted here rather than written into the page's prose, because prose drifts and this does
// not: a different fixture, or a change below the line, rewrites these numbers with the picture.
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
  lobes: stages.lobes.length,
  shapes: stages.shapes.length,
};

const steps = {
  fixture: name,
  width: record.width,
  height: record.height,
  counts,
  // Named for what the step shows, not for the stage it came from: `placements` and `shapes` are
  // two stages of one idea on this page — a lobe becomes a few corners, and then those corners
  // give way to open a seam — and the page merges them into one picture.
  lobes: outlined(stages.lobes),
  shapes: outlined(stages.shapes),
  pieces: record.pieces,
  paletteDomain: record.palette_domain,
};

const text = `${JSON.stringify(steps)}\n`;
writeFileSync(join(root, "app/src/steps.json"), text);
console.log(
  `app/src/steps.json     ${name}  ${counts.coordinates} coordinates, ${counts.regions} regions, ${counts.traced} traced, ${steps.lobes.length} lobes, ${steps.shapes.length} shapes, ` +
    `${steps.pieces.length} pieces  ${(text.length / 1024).toFixed(1)} KB`,
);
