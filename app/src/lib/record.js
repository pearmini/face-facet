// Reached by path rather than through the package entry, where `DEFAULTS` is deliberately not
// exported: it is the library's business, not a caller's. This app is not a caller — it lives in
// the repo, as the line below and every script in script/ already assume. Copying the seed here
// instead would be worse than reaching for it: `changedOptions` compares against it, so a
// drifted copy would record a seed that is no longer a change, and `npm run rebake` would
// inherit that silently.
import {DEFAULTS} from "../../../src/shapes.js";
import {domainOf} from "../../../shared/watercolor.js";

const RECORD_VERSION = 1;

// What a portrait becomes when it is written down.
//
// Two halves, kept apart on purpose. `pieces` is what gets drawn — every list query asks for it,
// and it is what a card's stored thumbnail was painted from, so the picture and the geometry
// are the same thing twice rather than two records to keep in step. It is small and rounded. `outlines` is the whole truth, the input
// `facePieces` replays to reproduce the geometry exactly; it is forty times larger and is read
// only when one portrait is opened.
//
// Which makes `pieces` a cache, and it does go stale: change the geometry and a card keeps the
// drawing it was saved with while /facet/:id replays the outlines and shows the new one.
// `npm run rebake` rebuilds the stale ones from the outlines they already hold. Postgres puts anything over a couple of kilobytes in out-of-line storage, compressed,
// and never decompresses a column nobody selected, so the big half costs the gallery nothing.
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

// Only what was asked for, never the default. Storing a seed of 42 in every row would freeze
// today's value into all of them, so a later change to the default would not reach the portraits
// already saved — and a replay would quietly keep drawing the old picture while claiming to be
// current.
//
// One key, since `facePieces` now takes one option. Kept as a field rather than written as `{}`,
// because this column and not the `seed` one is what a replay reads: `FacetPage` and
// `npm run rebake` both pass `row.options` back in, so a seed recorded only in the column beside
// it would be a seed that never reached the picture.
function changedOptions(options = {}) {
  const {seed} = options;
  return seed === undefined || seed === DEFAULTS.seed ? {} : {seed};
}

export function toRecord({width, height, inset = 0, options = {}, pieces, outlines, paletteDomain}) {
  return {
    version: RECORD_VERSION,
    width,
    height,
    inset,
    seed: options.seed ?? DEFAULTS.seed,
    options: changedOptions(options),
    pieces: pieces.map(toPiece),
    // The order colours were handed out in. Without it a card in the gallery takes whichever
    // colours its own list happens to produce, and the same hair comes out differently
    // depending on what loaded first.
    //
    // Taken from the caller when there is one to take: a live frame was drawn with an order
    // grown over many frames, and deriving it again from this one frame's pieces would store a
    // card that is not the picture that was kept.
    palette_domain: paletteDomain ?? domainOf(pieces),
    outlines,
  };
}

// The columns a record occupies, so the two writers do not each spell them out. Adding a field
// to `toRecord` and forgetting one of the inserts is a silent omission, not an error.
export function recordColumns(record) {
  return {
    version: record.version,
    width: record.width,
    height: record.height,
    inset: record.inset,
    seed: record.seed,
    options: record.options,
    pieces: record.pieces,
    outlines: record.outlines,
  };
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
