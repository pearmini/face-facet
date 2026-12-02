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
// A copy of a mask with everything outside a span of columns erased.
function maskWhere(mask, keep) {
  const channels = mask.channels ?? 1;
  const data = new Uint8Array(mask.data.length);
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      if (!keep(x)) continue;
      const i = (y * mask.width + x) * channels;
      for (let c = 0; c < channels; c++) data[i + c] = mask.data[i + c];
    }
  }
  return {width: mask.width, height: mask.height, data, channels};
}

function splitMask(mask, atX) {
  return [maskWhere(mask, (x) => x < atX), maskWhere(mask, (x) => x >= atX)];
}

function extractMask(segmentation, label) {
  const seg = segmentation.find((s) => s.label === label);
  return seg ? seg.mask : null;
}

/**
 * The regions of a picture: what the segmenter found, and the features of every face in it.
 *
 * The two halves come from different places and behave differently when there is more than one
 * person. The segmenter labels the whole image at once, so hair, neck, cloth and ears already
 * cover everybody — two heads of hair arrive as two parts of one `hair` region and are drawn
 * as such. The features do not: eyes, nose and mouth are built from landmarks, and landmarks
 * belong to one face.
 *
 * So the features are built per face and their names carry the face they belong to: the first
 * face's nose is `nose`, the second's is `nose#2`. The suffix is only ever added from the
 * second face on, which is what keeps a photograph of one person producing exactly the names
 * it produced before any of this existed — every committed fixture included.
 *
 * `feature()` in shared/watercolor.js strips the suffix, so the second person's nose is painted
 * the same colour as the first person's.
 */
export function faceRegions(faces, segmentation, irisConnections, {width, height}) {
  const regions = {};
  // One face arrives as the landmarks themselves rather than a list, which is what every
  // caller passed before there could be more than one.
  // `faces?.length`, not `faces`: an empty array is truthy, so a plain `faces ?` turned the
  // no-face case — the very one this guard is here for — into a list of one face with no
  // landmarks in it, and the loop below then read `.x` off nothing.
  const all = Array.isArray(faces?.[0]) ? faces : faces?.length ? [faces] : [];

  // Segmentation-based regions first, so the landmark features paint over them.
  if (segmentation) {
    for (const [label, name, type] of SEGMENT_REGIONS) {
      const mask = extractMask(segmentation, label);
      if (mask) regions[name] = {type, mask};
    }
  }

  // The frames, before the noses and the mouths, so those are drawn over them rather than
  // hidden behind them. Traced once for the whole picture; each face takes its own pair below.
  const glasses = segmentation && extractMask(segmentation, "eye_g");
  let lenses = null;
  if (glasses) {
    // The temples are in the mask too, so a shape fitted to it reaches from the lens back to
    // the ear — in a turned head that came out as one long oval across the whole face. They
    // are the one part of a pair of glasses that is thin, so an opening takes them off: eaten
    // in from every edge and then grown back, anything narrower than twice the radius does
    // not survive the first step to be grown back by the second.
    //
    // The radius comes from the picture rather than from the face, which is why a lens
    // sometimes vanishes: on a frame the face nearly fills, a thin rim is eaten before it can
    // be grown back. Left as it is on purpose. It cannot be measured against any report — a
    // report sends outlines and no photograph, so the mask is gone — it would move the geometry
    // of every picture, and face-relative is not obviously better anyway: for a tight portrait
    // it is the larger of the two, and a larger opening erases more. src/lenses.js now gives a
    // lost lens back from the other one, so this stopped being visible before it was decided.
    const arms = Math.max(2, Math.round(Math.min(glasses.width, glasses.height) / 100));
    lenses = grow(grow(glasses, -arms), arms);
  }

  // Which face each column of the glasses mask belongs to, decided once for the picture.
  //
  // A span alone is not enough to decide it. The spans are padded, so two faces standing close
  // together have overlapping ones, and `maskWhere` copies rather than consumes — so a column
  // inside both spans used to be handed to both faces, and each split it at its own bridge
  // into a spurious lens sitting over the other person's eye. In this repository's own two-face
  // photograph the margin was 16px in a 900px image. A column therefore goes to the single
  // nearest face, and to no one at all when it falls outside every span: a pair of glasses in
  // the frame whose wearer the landmarker never found is not the lone detected face's.
  const owner = lenses && columnOwners(all, lenses.width);

  all.forEach((landmarks, i) => {
    // `nose` for the first face, `nose#2` for the second. See the note above.
    const named = (name) => (i === 0 ? name : `${name}#${i + 1}`);

    if (irisConnections) {
      const {left: leftIrisConns, right: rightIrisConns} = irisConnections;
      const [lcx, lcy] = landmarkPx(landmarks, IRIS_LEFT_CENTER, width, height);
      const lr = irisRadius(landmarks, IRIS_LEFT_CENTER, leftIrisConns, width, height);
      regions[named("leftIris")] = {type: "circle", cx: lcx, cy: lcy, radius: lr};

      const [rcx, rcy] = landmarkPx(landmarks, IRIS_RIGHT_CENTER, width, height);
      const rr = irisRadius(landmarks, IRIS_RIGHT_CENTER, rightIrisConns, width, height);
      regions[named("rightIris")] = {type: "circle", cx: rcx, cy: rcy, radius: rr};
    }

    if (lenses) {
      // Everybody's glasses are in one mask, so a face takes only the part standing in front
      // of it before cutting that at its own bridge. Without the narrowing, the second face's
      // lenses are on the far side of the first face's bridge and both would be swept into
      // one of its two shapes — a lens-shaped ellipse stretched across the whole photograph.
      //
      // Skipped outright for a lone face, so a portrait of one person is cut exactly where it
      // was cut before: a span is an approximation, and there is nothing to separate.
      const mine = maskWhere(lenses, (x) => owner(x) === i);
      const bridge = landmarks[BRIDGE] ?? landmarks[6];
      const [left, right] = splitMask(mine, (bridge?.x ?? 0.5) * mine.width);
      regions[named("leftGlass")] = {type: "ellipse", mask: left, hollow: true};
      regions[named("rightGlass")] = {type: "ellipse", mask: right, hollow: true};
    }

    const nosePoints = NOSE_INDICES.map((n) => landmarkPx(landmarks, n, width, height));
    regions[named("nose")] = {type: "triangle", points: nosePoints};

    const mouthPoints = MOUTH_INDICES.map((n) => landmarkPx(landmarks, n, width, height));
    regions[named("mouth")] = {type: "polygon", points: mouthPoints};
  });

  return regions;
}

// The columns a face occupies, with room either side. Landmarks stop at the skin, and a pair
// of glasses is wider than the face wearing it.
function columnSpan(landmarks, width) {
  let min = Infinity;
  let max = -Infinity;
  for (const point of landmarks) {
    if (point.x < min) min = point.x;
    if (point.x > max) max = point.x;
  }
  const pad = (max - min) * 0.2;
  return [(min - pad) * width, (max + pad) * width];
}

// The face each column belongs to, or -1 for a column that belongs to none of them.
//
// Nearest centre among the faces whose span covers the column, so the answer is one face and
// never two. With a single face this is its span and nothing else, which is the point: the
// landmarker has a confidence threshold and the segmenter does not, so a second person it
// never found still has their frames in the mask, and they are not the first person's.
function columnOwners(faces, width) {
  const spans = faces.map((landmarks) => columnSpan(landmarks, width));
  const centres = faces.map((landmarks) => centreX(landmarks) * width);
  return (x) => {
    let owner = -1;
    let nearest = Infinity;
    for (let i = 0; i < spans.length; i++) {
      const [from, to] = spans[i];
      if (x < from || x > to) continue;
      const distance = Math.abs(x - centres[i]);
      if (distance < nearest) {
        nearest = distance;
        owner = i;
      }
    }
    return owner;
  };
}

function centreX(landmarks) {
  let sum = 0;
  for (const point of landmarks) sum += point.x;
  return sum / landmarks.length;
}
