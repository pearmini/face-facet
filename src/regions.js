const IRIS_LEFT_CENTER = 473;
const IRIS_RIGHT_CENTER = 468;
const NOSE_INDICES = [8, 98, 327];
const MOUTH_INDICES = [57, 287, 17];

// Xenova/face-parsing emits the class name as the label. Listed back to front: the
// features drawn from landmarks go on top of these.
//
// skin is not drawn — the face is left bare — but it still holds its ground, so that hair
// wrapping round a head is cut along the face rather than closing over it. Leaving it out
// altogether made the hair a slab across the face.
const SEGMENT_REGIONS = [
  ["skin", "skin", "obstacle"],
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

  // Nose
  const nosePoints = NOSE_INDICES.map((i) => landmarkPx(landmarks, i, width, height));
  regions.nose = {type: "triangle", points: nosePoints};

  // Mouth
  const mouthPoints = MOUTH_INDICES.map((i) => landmarkPx(landmarks, i, width, height));
  regions.mouth = {type: "triangle", points: mouthPoints};

  return regions;
}
