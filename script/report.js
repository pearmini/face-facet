// What every saved case measures, as one table.
//
//   node script/report.js
//
// This is the readout that has been arriving by copy-and-paste. The numbers that matter when a
// change to the drawing is being judged are all here: how many pieces a picture is made of, how
// fat the thinnest one is, how far apart the biggest and smallest are, and whether anything
// overlaps anything it should not. Run it before a change and after, and the difference is the
// argument for or against.

import {readFileSync, readdirSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import polygonClipping from "polygon-clipping";
import {compactness, polygonArea} from "../src/polygon.js";
import {facePieces} from "../src/shapes.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures");

const drawn = (list) => list.filter((shape) => !shape.feature && shape.type === "polygon");
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] : 0;
};

// An intersection comes back as parts, each its outline followed by its holes. Counting only
// the outlines overstates anything hollow — a pair of glasses is a ring, and the eye inside it
// is not part of the lens.
const area = (parts) =>
  parts.reduce((sum, rings) => sum + polygonArea(rings[0]) - rings.slice(1).reduce((h, r) => h + polygonArea(r), 0), 0);

function overlap(rings) {
  let total = 0;
  for (let i = 0; i < rings.length; i++) {
    for (let j = i + 1; j < rings.length; j++) {
      try {
        total += area(polygonClipping.intersection([rings[i]], [rings[j]]));
      } catch {
        // A ring too degenerate to intersect is reported as a shape, not silently counted.
      }
    }
  }
  return total;
}

const names = readdirSync(FIXTURES)
  .filter((file) => file.endsWith(".outline.json"))
  .map((file) => file.slice(0, -".outline.json".length))
  .sort();

if (!names.length) {
  console.error("no fixtures in test/fixtures — run `npm run dev`, open a case and press Save");
  process.exit(1);
}

const columns = [
  "case",
  "shapes",
  "pieces",
  "fat med",
  "fat min",
  "spread",
  "under .2",
  "shape lap",
  "piece lap",
  "notes",
];
const widths = [16, 6, 6, 7, 7, 6, 8, 9, 9, 5];
console.log(columns.map((c, i) => (i === 0 ? c.padEnd(widths[0]) : c.padStart(widths[i]))).join("  "));

const every = [];
for (const name of names) {
  const outline = JSON.parse(readFileSync(join(FIXTURES, `${name}.outline.json`), "utf8"));
  const played = facePieces(outline, outline.options ?? {});
  const replayed = {...played.stages, pieces: played.pieces, notes: played.notes};
  const shapes = drawn(replayed.shapes);
  const pieces = drawn(replayed.pieces);
  const fats = pieces.map((piece) => compactness(piece.points));
  const areas = pieces.map((piece) => polygonArea(piece.points));
  every.push(...fats);
  // Math.min of nothing is Infinity and the spread of nothing is NaN, which read as measurements
  // rather than as the absence of one.
  if (!pieces.length) {
    console.log(`${name.padEnd(widths[0])}  ${String(shapes.length).padStart(widths[1])}  nothing drawn`);
    continue;
  }

  // Pieces of one shape are supposed to touch along their cuts, so they are only ever measured
  // against their own siblings — two pieces of different shapes overlapping is the other column.
  let pieceLap = 0;
  const groups = new Map();
  for (const piece of pieces) {
    if (!groups.has(piece.shape)) groups.set(piece.shape, []);
    groups.get(piece.shape).push(piece.points);
  }
  for (const group of groups.values()) pieceLap += overlap(group);

  console.log(
    [
      name.padEnd(widths[0]),
      String(shapes.length).padStart(widths[1]),
      String(pieces.length).padStart(widths[2]),
      median(fats).toFixed(3).padStart(widths[3]),
      Math.min(...fats)
        .toFixed(3)
        .padStart(widths[4]),
      (Math.max(...areas) / Math.min(...areas)).toFixed(0).concat("x").padStart(widths[5]),
      String(fats.filter((f) => f < 0.2).length).padStart(widths[6]),
      overlap(shapes.map((s) => s.points))
        .toFixed(0)
        .padStart(widths[7]),
      pieceLap.toFixed(0).padStart(widths[8]),
      String(replayed.notes.length).padStart(widths[9]),
    ].join("  "),
  );
}
console.log(
  `\n${names.length} cases, ${every.length} pieces | median fatness ${median(every).toFixed(3)} | ` +
    `${every.filter((f) => f < 0.12).length} under 0.12, ${every.filter((f) => f < 0.2).length} under 0.2`,
);
