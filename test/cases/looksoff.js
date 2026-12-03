// The "Looks off?" reports, fetched from the table as the page loads.
//
// One case per report, in the same panels as a test case, so a picture somebody complained
// about can be read the same way a good one is.
//
// The rows are read live, which means the menu is whatever the table holds right now rather
// than whatever was last copied out of it. The cost is that these cases need the network and
// the two Supabase variables, which is why a failure explains itself below rather than
// emptying the menu.
//
// Three reports are the exception and are kept in `test/fixtures` as well: the ones that showed
// a face wearing one lens, or three. A bug nobody can replay is a bug that comes back, and the
// suite cannot reach a table. They are copied in deliberately, one at a time, and they are not
// examples — `script/make-examples.js` bakes only the fixtures it has names for, so nothing
// here can reach the archive page by being saved in the right folder.
//
// A report carries the traced outlines and whatever its sender typed. Not the photograph: the
// camera frame is measured and discarded in the browser and was never sent. Not the
// landmarks either. `faceShapes` replays the outlines to exactly the picture complained about.
import {el, replayPanels} from "./replay.js";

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

// One report, drawn. The outlines are fetched here rather than with the list: they are the
// large half, around eighty kilobytes a row, and a menu of twenty would be two megabytes
// downloaded to show one. Postgres keeps the column compressed out of line, so the list query
// pays nothing for leaving it out.
function reportCase(row) {
  const fn = async () => {
    const [full] = await query(`select=outlines&id=eq.${encodeURIComponent(row.id)}`);
    if (!full) throw new Error(`report ${row.id} is gone`);
    const when = new Date(row.created_at).toISOString().replace("T", " ").slice(0, 16);
    return replayPanels(full.outlines, {
      size: {width: row.width, height: row.height},
      options: row.options && Object.keys(row.options).length ? row.options : {},
      note: row.note ?? "Reported without a note.",
      faint: !row.note,
      measured: `${row.id}  ·  ${when}${row.resolved_at ? `  ·  resolved ${row.resolved_at.slice(0, 16).replace("T", " ")}` : ""}`,
    });
  };
  // Read by the menu, which labels a resolved report and sorts it to the end. A flag on the
  // case rather than a second lookup: the page already holds these and the table is one round
  // trip away.
  fn.resolved = Boolean(row.resolved_at);
  return fn;
}

/**
 * Mark a report dealt with, or open it again.
 *
 * Not a request to the table. `reports` grants no update to the key this page holds, on purpose
 * — see app/supabase/reports.sql — so this posts to the dev server, which holds the service key
 * on the Node side and writes the one column. Which means it works where the dev page works
 * and nowhere else, triage being a thing one person does on one machine.
 */
export async function setResolved(id, resolved) {
  const response = await fetch("/report/resolve", {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({id, resolved}),
  });
  // The dev server answers JSON for both outcomes, but a middleware that threw before reaching
  // ours would answer HTML — so a body that will not parse is reported as the status it came
  // with rather than as a JSON syntax error from somewhere unexplained.
  const answer = await response.json().catch(() => ({ok: false, error: `${response.status} ${response.statusText}`}));
  if (!answer.ok) throw new Error(answer.error);
  return answer.resolved;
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
  // Newest first, and nothing about resolved here. The menu sorts the resolved ones to the end
  // itself, because it has to: clicking Resolve must move that entry without going back to the
  // table, and an order kept in two places would then disagree with itself.
  const rows = await query("select=id,created_at,width,height,options,note,resolved_at&order=created_at.desc");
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
