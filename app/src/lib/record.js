import {DEFAULTS} from "face-facet";
import {domainOf} from "../../../shared/watercolor.js";

export const RECORD_VERSION = 1;

// What a portrait becomes when it is written down.
//
// Two halves, kept apart on purpose. `pieces` is what gets drawn — every list query asks for it,
// so it is small and rounded. `outlines` is the whole truth, the input `faceShapes` replays to
// reproduce the geometry exactly; it is forty times larger and is read only when one portrait is
// opened. Postgres puts anything over a couple of kilobytes in out-of-line storage, compressed,
// and never decompresses a column nobody selected, so the big half costs the archive nothing.
//
// The photograph is not here, in any form, at any size. That is the point rather than an
// oversight: the camera frame is drawn, measured and discarded in the browser.

// Half a pixel for coordinates. The pieces are drawn at a few hundred pixels across and the
// washes wander further than this on their own, so nothing visible survives at finer precision —
// it is a third of the bytes for a difference no eye or filter can find.
const point = (v) => Math.round(v * 2) / 2;
const round = (v) => Math.round(v * 1000) / 1000;

// `shape` and `cuts` are dropped. The watercolour renderer reads neither: `shape` points into a
// list of whole outlines that is not stored, and the gaps `cuts` describes are already cut into
// the coordinates. Both are recoverable by replaying `outlines`, which is exactly the division
// of labour between the two halves.
function toPiece(shape) {
  const piece = {type: shape.type, region: shape.region};
  if (shape.feature) piece.feature = true;
  if (shape.points) piece.points = shape.points.map(([x, y]) => [point(x), point(y)]);
  for (const key of ["cx", "cy", "rx", "ry", "radius", "rotate", "thickness"]) {
    if (shape[key] !== undefined) piece[key] = round(shape[key]);
  }
  return piece;
}

// Only what was asked for, never the defaults. Storing all fifteen would freeze today's values
// into every row, so a later change to a default would not reach the portraits already saved —
// and a replay would quietly keep drawing the old picture while claiming to be current.
function changedOptions(options = {}) {
  const changed = {};
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== DEFAULTS[key]) changed[key] = value;
  }
  return changed;
}

export function toRecord({width, height, inset = 0, options = {}, triangles, outlines}) {
  return {
    version: RECORD_VERSION,
    width,
    height,
    inset,
    seed: options.seed ?? DEFAULTS.seed,
    options: changedOptions(options),
    pieces: triangles.map(toPiece),
    // The order colours were handed out in. Without it a card in the archive takes whichever
    // colours its own list happens to produce, and the same hair comes out differently
    // depending on what loaded first.
    palette_domain: domainOf(triangles),
    outlines,
  };
}

/** A 256px WebP of the finished picture, for the archive grid. ~8-15KB. */
export function toThumbnail(canvas, size = 256) {
  const scale = size / Math.max(canvas.width, canvas.height);
  const thumb = document.createElement("canvas");
  thumb.width = Math.max(1, Math.round(canvas.width * scale));
  thumb.height = Math.max(1, Math.round(canvas.height * scale));
  const context = thumb.getContext("2d");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  return new Promise((resolve) => thumb.toBlob(resolve, "image/webp", 0.8));
}

// Checked before sending, so a bad record is refused with something readable rather than by a
// constraint error from Postgres. The constraint is still there and is the one that counts —
// this is the manners, not the lock.
export function validateRecord(record) {
  if (!Array.isArray(record.pieces) || !record.pieces.length) return "there is nothing to save";
  if (record.pieces.length > 400) return "that is far more pieces than a face makes";
  if (!(record.width > 0 && record.height > 0)) return "the picture has no size";
  const bytes = JSON.stringify(record.pieces).length;
  if (bytes > 65536) return "the drawing is too large to store";
  return null;
}
