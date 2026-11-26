import {contours} from "d3-contour";
import {polygonArea} from "./polygon.js";

// A part this much smaller than the region's biggest one is speckle from the segmenter.
const MIN_PART_AREA = 0.05;

// Grows a mask by radius, as a separable max filter. Neighbouring regions are simplified
// apart from one another, so their shared border lands in two different places and leaves a
// wedge of background between them; overlapping them first means one always covers the seam.
export function dilate(mask, radius) {
  const {width, height, data, channels = 1} = mask;
  // Rounded because the window is walked by array index: a fractional bound reads past every
  // slot as undefined and the mask comes back empty.
  const r = Math.round(radius);
  if (!(r > 0)) return mask;
  const source = new Uint8Array(width * height);
  for (let i = 0; i < source.length; i++) source[i] = data[i * channels];
  const wide = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let best = 0;
      for (let k = Math.max(0, x - r), end = Math.min(width - 1, x + r); k <= end; k++) {
        const v = source[y * width + k];
        if (v > best) best = v;
      }
      wide[y * width + x] = best;
    }
  }
  const grown = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let best = 0;
      for (let k = Math.max(0, y - r), end = Math.min(height - 1, y + r); k <= end; k++) {
        const v = wide[k * width + x];
        if (v > best) best = v;
      }
      grown[y * width + x] = best;
    }
  }
  return {width, height, data: grown, channels: 1};
}

// The outer rings of a mask, largest first. A region can be split into several parts — two
// shoulders of a collar, hair either side of a face — and each is traced on its own, since
// joining disjoint rings into one point list would triangulate into nonsense.
export function maskToContours(mask) {
  const {width, height, data, channels = 1} = mask;
  const values = new Float32Array(width * height);
  for (let i = 0; i < values.length; i++) {
    values[i] = data[i * channels] / 255;
  }
  const contour = contours().size([width, height]).contour(values, 0.5);
  const rings = contour.coordinates.map((polygon) => polygon[0]).filter((ring) => ring?.length >= 4);
  if (!rings.length) return [];
  const ranked = rings.map((ring) => ({ring, area: polygonArea(ring)})).sort((a, b) => b.area - a.area);
  const floor = ranked[0].area * MIN_PART_AREA;
  return ranked.filter((d) => d.area >= floor).map((d) => d.ring);
}
