// The "Looks off?" reports, fetched from the table as the page loads.
//
// One case per report, in the same panels as a test case, so a picture somebody complained
// about can be read the same way a good one is.
//
// Nothing is kept in the repository. The rows are read live, which means the menu is whatever
// the table holds right now rather than whatever was last copied out of it — and no face
// geometry belonging to someone else sits in git. The cost is that these cases need the
// network and the two Supabase variables, which is why a failure explains itself below rather
// than emptying the menu.
//
// A report carries the traced outlines and whatever its sender typed. Not the photograph: the
// camera frame is measured and discarded in the browser and was never sent. Not the
// landmarks either. `faceShapes` replays the outlines to exactly the picture complained about.
import {faceShapes} from "../../src/shapes.js";
import {compare, renderReport, renderRough, renderShapes, renderWatercolor} from "../render.js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Straight REST rather than @supabase/supabase-js. The client's job is auth, realtime and
// storage, none of which this does — two reads with a header is the whole of it, and the dev
// page should not pull a library in to make them.
async function query(search) {
  // A deadline, because the failure this has to survive is not only a refused request but a
  // request that never answers — on hotel wifi the menu would otherwise wait for ever with
  // nothing on screen explaining why.
  const response = await fetch(`${url}/rest/v1/reports?${search}`, {
    headers: {apikey: key, Authorization: `Bearer ${key}`},
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
}

function el(tag, style, text) {
  const node = document.createElement(tag);
  node.style.cssText = style;
  if (text) node.textContent = text;
  return node;
}

// The complaint, above the evidence. A case is only worth opening if you can tell at a glance
// what you are looking at, and "it looks off" is not that.
function describe(note, measured) {
  const box = el(
    "div",
    "margin:0 0 12px;padding:0.7em 0.9em;border-radius:8px;background:#f3ead6;" +
      "font:13px/1.6 ui-sans-serif,system-ui,sans-serif;color:#141414",
  );
  // Somebody else's sentence, set as text rather than markup, and kept whole — newlines
  // included, because two complaints on two lines is a shape worth seeing.
  const said = el("div", "white-space:pre-wrap", note ?? "Reported without a note.");
  if (!note) said.style.color = "#6b6b6b";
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
    "no photograph — a report sends the outlines only",
  );
}

// One report, drawn. The outlines are fetched here rather than with the list: they are the
// large half, around eighty kilobytes a row, and a menu of twenty would be two megabytes
// downloaded to show one. Postgres keeps the column compressed out of line, so the list query
// pays nothing for leaving it out.
function reportCase(row) {
  return async () => {
    const [full] = await query(`select=outlines&id=eq.${encodeURIComponent(row.id)}`);
    if (!full) throw new Error(`report ${row.id} is gone`);
    const outlines = full.outlines;
    const width = outlines.width ?? row.width;
    const height = outlines.height ?? row.height;
    const options = row.options && Object.keys(row.options).length ? row.options : {};
    const {shapes, lobes, placements, triangles, contours, notes} = faceShapes(outlines, options);
    const trace = {width, height, filled: false};
    const room = Math.round(Math.min(width, height) * 0.05);

    const when = new Date(row.created_at).toISOString().replace("T", " ").slice(0, 16);
    const drawn = triangles.filter((shape) => !shape.feature && shape.points).length;
    const node = document.createElement("div");
    node.append(
      describe(
        row.note,
        `${row.id}  ·  ${when}  ·  ${width}x${height}  ·  ${triangles.length} shapes, ${drawn} drawn pieces`,
      ),
      compare(
        [
          missingPhoto(width, height),
          renderShapes(contours, {...trace, strokeWidth: 4}),
          renderShapes(lobes, {...trace, strokeWidth: 4}),
          renderShapes(placements, {...trace, strokeWidth: 4}),
          renderShapes(shapes, trace),
          renderShapes(triangles, {width, height, pad: room}),
          renderRough(triangles, {width, height, pad: room}),
          renderWatercolor(triangles, {width, height, pad: room}),
          renderReport({width, height, shapes, placements, triangles, notes}),
        ],
        {rows: [5, 3, 1]},
      ),
    );
    return node;
  };
}

// A case that only explains why there are no cases. Better than an empty category, which looks
// like the page is broken rather than like the table is empty or the network is down.
function explain(lines) {
  return async () => {
    const box = el(
      "div",
      "padding:1em;border-radius:8px;background:#f3ead6;font:13px/1.7 ui-monospace,monospace;color:#141414",
    );
    for (const line of lines) box.append(el("div", "", line));
    return box;
  };
}

// Built at load, because the menu has to know its entries before anything is selected. One
// request, and it never asks for `outlines`.
async function load() {
  if (!url || !key) {
    return {
      noCredentials: explain([
        "VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY were not found.",
        "",
        "vite.config.js reads them from app/.env.local — copy app/.env.example there.",
      ]),
    };
  }
  const rows = await query("select=id,created_at,width,height,options,note&order=created_at.desc");
  if (!rows.length) return {noReports: explain(["The reports table is empty."])};
  // Keyed by the whole id. The first block of a uuid would read better in the menu, but two
  // reports sharing one would silently collide and the second would replace the first — a
  // report quietly missing is the one failure this page must not have.
  const cases = {};
  for (const row of rows) cases[row.id] = reportCase(row);
  return cases;
}

// Loaded when the category is chosen, not when this module is imported.
//
// A top-level `await` here would put a Supabase round trip in the module graph of the whole
// page: the ten pipeline cases, which need no network at all, could not render until it
// settled, and script/shoot.js — which waits on the page the moment it loads — would
// screenshot an empty document. Deferring it costs one `await` in the menu and nothing else.
//
// The result is remembered, so switching categories back and forth is one request, not one per
// switch. A failure is remembered too, deliberately: it becomes a case that says what went
// wrong, and reloading the page is how you retry.
let loaded = null;

export default function cases() {
  loaded ??= load().catch((error) => ({
    unavailable: explain(["The reports could not be fetched.", "", String(error.message ?? error)]),
  }));
  return loaded;
}
