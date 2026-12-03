// A case drawn from outlines rather than from a photograph.
//
// Two kinds of case need this and they arrive from opposite directions: the "Looks off?" reports
// fetched live from the table, and the three of them kept in test/fixtures because they are the
// pictures this repository fixed a bug with. Both have the same thing in hand — the traced
// outlines and nothing else — and both want the same panels as a test case, so the panels live
// here and neither draws its own.
//
// Everything below the tracing step is arithmetic, so replaying outlines gives back exactly the
// picture somebody was looking at, on any machine, with no model and no photograph.
import {facePieces} from "../../src/shapes.js";
import {compare, renderReport, renderRough, renderShapes, renderWatercolor} from "../render.js";

export function el(tag, style, text) {
  const node = document.createElement(tag);
  node.style.cssText = style;
  if (text) node.textContent = text;
  return node;
}

// What the case is, above the evidence. A case is only worth opening if you can tell at a glance
// what you are looking at, and "it looks off" is not that.
function describe(note, measured, faint) {
  const box = el(
    "div",
    "margin:0 0 12px;padding:0.7em 0.9em;border-radius:8px;background:#f3ead6;" +
      "font:13px/1.6 ui-sans-serif,system-ui,sans-serif;color:#141414",
  );
  // Somebody else's sentence, set as text rather than markup, and kept whole — newlines
  // included, because two complaints on two lines is a shape worth seeing.
  const said = el("div", "white-space:pre-wrap", note);
  if (faint) said.style.color = "#6b6b6b";
  box.append(said, el("div", "margin-top:0.35em;font:12px/1.6 ui-monospace,monospace;color:#6b6b6b", measured));
  return box;
}

// Where the photograph would be in a test case. Same proportions as the picture, so the row of
// panels keeps its shape.
function missingPhoto(width, height) {
  return el(
    "div",
    // border-box, or the padding is added to the 100% width `compare` sets and the panel grows
    // out of its grid track — 24px wider than the column, overlapping the panel beside it and
    // standing taller than the row.
    `aspect-ratio:${width}/${height};box-sizing:border-box;display:flex;align-items:center;` +
      "justify-content:center;text-align:center;padding:1em;background:#111;color:#8a8a8a;" +
      "border-radius:2px;font:12px/1.6 ui-monospace,monospace",
    "no photograph — the outlines only",
  );
}

/**
 * The panels of a test case, drawn from outlines.
 *
 * `note` is what the case is: somebody's complaint for a report, a line about what went wrong
 * for one kept as a fixture. `measured` is the line of numbers under it.
 *
 * `photo` is the picture to stand in the first panel. A report has none and gets the placeholder
 * below, which is what this was written for; a portrait replayed from its saved outlines does
 * have one, because the photograph is in test/images and loading it costs nothing. Only the
 * masks are missing from a replay, and only those — see the note in portrait.js.
 */
export function replayPanels(outlines, {options = {}, note, measured, faint = false, size, photo} = {}) {
  // `size` is the row's own width and height, for a report whose outlines somehow lack them:
  // the panel below divides by these, and `undefined` there is an aspect-ratio of NaN and a
  // row of panels with no shape at all rather than a case that says what is wrong.
  const width = outlines.width ?? size?.width;
  const height = outlines.height ?? size?.height;
  const {pieces, notes, stages} = facePieces(outlines, options);
  const {shapes, lobes, placements, contours} = stages;
  const trace = {width, height, filled: false};
  const room = Math.round(Math.min(width, height) * 0.05);
  const drawn = pieces.filter((shape) => !shape.feature && shape.points).length;

  const node = document.createElement("div");
  node.append(
    describe(note, `${measured}  ·  ${width}x${height}  ·  ${pieces.length} shapes, ${drawn} drawn pieces`, faint),
    compare(
      [
        photo ?? missingPhoto(width, height),
        renderShapes(contours, {...trace, strokeWidth: 4}),
        renderShapes(lobes, {...trace, strokeWidth: 4}),
        renderShapes(placements, {...trace, strokeWidth: 4}),
        renderShapes(shapes, trace),
        renderShapes(pieces, {width, height, pad: room}),
        renderRough(pieces, {width, height, pad: room}),
        renderWatercolor(pieces, {width, height, pad: room}),
        renderReport({width, height, shapes, placements, pieces, notes}),
      ],
      {rows: [5, 3, 1]},
    ),
  );
  return node;
}
