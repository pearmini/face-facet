import {contours} from "d3-contour";
import {ringsArea} from "./polygon.js";

// Moves every edge of a mask by radius, as a separable morphological filter: outwards when
// positive, inwards when negative. Regions are simplified independently of one another, so a
// shared border ends up in two different places — growing them first means one always covers
// the seam, shrinking them pulls the pair apart so neither strays over the other.
//
// The window is clamped rather than padded, so the frame edge neither grows nor eats into a
// region that runs off the side of the picture.
export function grow(mask, radius) {
  const {width, height, data, channels = 1} = mask;
  // Rounded because the window is walked by array index: a fractional bound reads past every
  // slot as undefined and the mask comes back empty.
  const r = Math.round(Math.abs(radius));
  if (!(r > 0)) return mask;
  const out = radius > 0;
  const seed = out ? 0 : 255;
  const better = out ? (v, best) => v > best : (v, best) => v < best;

  const source = new Uint8Array(width * height);
  for (let i = 0; i < source.length; i++) source[i] = data[i * channels];

  const wide = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let best = seed;
      for (let k = Math.max(0, x - r), end = Math.min(width - 1, x + r); k <= end; k++) {
        const v = source[y * width + k];
        if (better(v, best)) best = v;
      }
      wide[y * width + x] = best;
    }
  }
  const moved = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let best = seed;
      for (let k = Math.max(0, y - r), end = Math.min(height - 1, y + r); k <= end; k++) {
        const v = wide[k * width + x];
        if (better(v, best)) best = v;
      }
      moved[y * width + x] = best;
    }
  }
  return {width, height, data: moved, channels: 1};
}

// The parts of a mask, largest first. A region can be split into several — two shoulders of a
// collar — and each is traced on its own. Each part is a list of rings: its outline, then any
// holes in it, which hair wrapping round a face leaves.
export function maskToContours(mask) {
  const {width, height, data, channels = 1} = mask;
  const values = new Float32Array(width * height);
  for (let i = 0; i < values.length; i++) {
    values[i] = data[i * channels] / 255;
  }
  const contour = contours().size([width, height]).contour(values, 0.5);
  const parts = contour.coordinates
    .map((polygon) => polygon.filter((ring) => ring?.length >= 4))
    .filter((rings) => rings.length);
  if (!parts.length) return [];
  // Biggest first, and nothing dropped: whether a piece is too small to draw is decided once,
  // on the finished shapes, rather than here on a traced part that has yet to be simplified,
  // placed, moved aside for its neighbours and pruned.
  return parts
    .map((rings) => ({rings, area: ringsArea(rings)}))
    .sort((a, b) => b.area - a.area)
    .map((d) => d.rings);
}
