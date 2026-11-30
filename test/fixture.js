// What a saved case holds, defined in one place because two programs write it and two read it.
//
// The pictures are decided by two neural networks, and neither agrees with itself across
// machines: the landmarker runs float16, and the segmenter's lobes "appear and vanish between
// one machine and the next" (src/segments.js). So a bug seen in one browser cannot be measured
// in another, and the only way to compare has been to read coordinates off the page and paste
// them into a conversation.
//
// A fixture ends that. It records the outlines as one machine traced them, and everything the
// pipeline then made of them. Replaying the outlines anywhere gives the same answer, because
// nothing below the tracing step is anything but arithmetic.

export const VERSION = 1;

// A shape is its geometry and nothing else. What colour it is drawn, which panel it appears in
// and what it is called on screen are a renderer's business and stay out of the file.
// `id` names a shape and `shape` names the shape a piece was cut from, which is the only way to
// tell which pieces belong together: several shapes share a region.
const FIELDS = [
  "type",
  "region",
  "feature",
  "id",
  "shape",
  "cuts",
  "points",
  "cx",
  "cy",
  "rx",
  "ry",
  "radius",
  "rotate",
  "thickness",
];

function geometry(list) {
  return list.map((shape) =>
    Object.fromEntries(FIELDS.filter((key) => shape[key] !== undefined).map((key) => [key, shape[key]])),
  );
}

// The two halves of a fixture, which change at very different rates.
//
// The outlines change only when the photograph or a model changes, and they are much the larger
// of the two. What the pipeline makes of them changes with every optimization. Kept apart, a
// tuning session rewrites a few tens of kilobytes rather than the lot, and the history stays
// readable.
export function toFixture(name, {file, options, result}) {
  const {width, height, inset, regions} = result.outlines;
  return {
    outline: {
      version: VERSION,
      case: name,
      file,
      options: options ?? null,
      width,
      height,
      inset,
      // Kept though the pipeline no longer needs them: the nose and the mouth are built from
      // four landmark indices apiece, and when one of those looks wrong these are the evidence.
      landmarks: result.landmarks,
      regions,
    },
    expected: {
      version: VERSION,
      case: name,
      width,
      height,
      lobes: geometry(result.lobes),
      placements: geometry(result.placements),
      shapes: geometry(result.shapes),
      triangles: geometry(result.triangles),
      notes: result.notes,
    },
  };
}

// The outlines are written on one line and the rest indented, for the same reason they are kept
// in separate files: nobody reads a traced ring, and everybody reads a diff of the pieces that
// were drawn. Coordinate pairs are pulled back onto their own line so a shape is a handful of
// lines rather than a column of single numbers.
export function toText(value, {pretty = true} = {}) {
  if (!pretty) return JSON.stringify(value) + "\n";
  return JSON.stringify(value, null, 2).replace(/\[\n\s+(-?[\d.eE+-]+),\n\s+(-?[\d.eE+-]+)\n\s+\]/g, "[$1, $2]") + "\n";
}

export function fixtureFiles(name, source) {
  const {outline, expected} = toFixture(name, source);
  return {
    "outline.json": toText(outline, {pretty: false}),
    "expected.json": toText(expected),
  };
}
