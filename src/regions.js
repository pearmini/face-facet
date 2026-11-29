import {grow} from "./contour.js";

const IRIS_LEFT_CENTER = 473;
const IRIS_RIGHT_CENTER = 468;
const NOSE_INDICES = [8, 98, 327];
// The mouth as a lens across both lips: left corner, the top of the upper lip, right corner,
// the bottom of the lower. Three points taken from the corners and the lower lip alone drew
// the bottom half of a mouth and drew it as a downward wedge, which reads as a frown whatever
// the face is doing; the line between the corners is what makes a mouth a mouth, and with the
// upper lip there it falls inside the shape rather than along its top edge.
const MOUTH_INDICES = [61, 0, 291, 17];

// Xenova/face-parsing emits the class name as the label. Listed back to front: the
// features drawn from landmarks go on top of these.
const SEGMENT_REGIONS = [
  ["cloth", "cloth", "contour"],
  ["neck", "neck", "contour"],
  ["hair", "hair", "contour"],
  ["hat", "hat", "contour"],
  ["l_ear", "leftEar", "ellipse"],
  ["r_ear", "rightEar", "ellipse"],
];

function landmarkPx(lm, index, w, h) {
  const p = lm[index];
  return [p.x * w, p.y * h];
}

function irisRadius(lm, centerIndex, connections, w, h) {
  const center = lm[centerIndex];
  const cx = center.x * w;
  const cy = center.y * h;
  let radius = Infinity;
  for (const {start, end} of connections) {
    const a = lm[start];
    const b = lm[end];
    const ax = a.x * w,
      ay = a.y * h;
    const bx = b.x * w,
      by = b.y * h;
    const dx = bx - ax,
      dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = 0;
    if (l2) t = ((cx - ax) * dx + (cy - ay) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    const r = Math.hypot(cx - (ax + t * dx), cy - (ay + t * dy));
    radius = Math.min(r, radius);
  }
  return radius;
}

// The bridge of the nose, where a pair of glasses is cut in two.
const BRIDGE = 168;

// Halves a mask down a vertical line, as two masks of the same size with everything on the
// wrong side of the line erased.
//
// Glasses arrive under one label and trace as one part, because the bridge joins the lenses,
// so a shape fitted to the mask is a single ellipse lying across the whole face. Cutting the
// mask first is what makes them a pair.
function splitMask(mask, atX) {
  const make = (keep) => {
    const data = new Uint8Array(mask.data.length);
    for (let y = 0; y < mask.height; y++) {
      for (let x = 0; x < mask.width; x++) {
        if (!keep(x)) continue;
        const i = (y * mask.width + x) * (mask.channels ?? 1);
        for (let c = 0; c < (mask.channels ?? 1); c++) data[i + c] = mask.data[i + c];
      }
    }
    return {width: mask.width, height: mask.height, data, channels: mask.channels ?? 1};
  };
  return [make((x) => x < atX), make((x) => x >= atX)];
}

function extractMask(segmentation, label) {
  const seg = segmentation.find((s) => s.label === label);
  return seg ? seg.mask : null;
}

export function faceRegions(landmarks, segmentation, irisConnections, {width, height}) {
  const regions = {};

  // Segmentation-based regions first, so the landmark features paint over them.
  if (segmentation) {
    for (const [label, name, type] of SEGMENT_REGIONS) {
      const mask = extractMask(segmentation, label);
      if (mask) regions[name] = {type, mask};
    }
  }

  // Irises
  if (irisConnections) {
    const {left: leftIrisConns, right: rightIrisConns} = irisConnections;
    const [lcx, lcy] = landmarkPx(landmarks, IRIS_LEFT_CENTER, width, height);
    const lr = irisRadius(landmarks, IRIS_LEFT_CENTER, leftIrisConns, width, height);
    regions.leftIris = {type: "circle", cx: lcx, cy: lcy, radius: lr};

    const [rcx, rcy] = landmarkPx(landmarks, IRIS_RIGHT_CENTER, width, height);
    const rr = irisRadius(landmarks, IRIS_RIGHT_CENTER, rightIrisConns, width, height);
    regions.rightIris = {type: "circle", cx: rcx, cy: rcy, radius: rr};
  }

  // Glasses before the nose and the mouth, so those are drawn over the frames rather than
  // hidden behind them. Cut at the bridge so each lens gets its own shape, and hollow,
  // because a filled lens puts out the eye behind it.
  const glasses = segmentation && extractMask(segmentation, "eye_g");
  if (glasses) {
    // The temples are in the mask too, so a shape fitted to it reaches from the lens back to
    // the ear — in a turned head that came out as one long oval across the whole face. They
    // are the one part of a pair of glasses that is thin, so an opening takes them off: eaten
    // in from every edge and then grown back, anything narrower than twice the radius does
    // not survive the first step to be grown back by the second.
    const arms = Math.max(2, Math.round(Math.min(glasses.width, glasses.height) / 100));
    const lenses = grow(grow(glasses, -arms), arms);
    const bridge = landmarks[BRIDGE] ?? landmarks[6];
    const [left, right] = splitMask(lenses, (bridge?.x ?? 0.5) * lenses.width);
    regions.leftGlass = {type: "ellipse", mask: left, hollow: true};
    regions.rightGlass = {type: "ellipse", mask: right, hollow: true};
  }

  // Nose
  const nosePoints = NOSE_INDICES.map((i) => landmarkPx(landmarks, i, width, height));
  regions.nose = {type: "triangle", points: nosePoints};

  // Mouth
  const mouthPoints = MOUTH_INDICES.map((i) => landmarkPx(landmarks, i, width, height));
  regions.mouth = {type: "polygon", points: mouthPoints};

  return regions;
}
