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
import {recordColumns, validateRecord} from "../../app/src/lib/record.js";
import {copiedFrom, copiedNote, facetId} from "../../shared/reports.js";
import {el, replayPanels} from "./replay.js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Straight REST rather than @supabase/supabase-js. The client's job is auth, realtime and
// storage, none of which this does — two reads with a header is the whole of it, and the dev
// page should not pull a library in to make them.
async function query(path, options) {
  // A deadline, because the failure this has to survive is not only a refused request but a
  // request that never answers — on hotel wifi the menu would otherwise wait for ever with
  // nothing on screen explaining why.
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {apikey: key, Authorization: `Bearer ${key}`, ...options?.headers},
    signal: AbortSignal.timeout(15000),
  });
  // The body, not just the status. A refused insert is a plpgsql exception from the rate-limit
  // trigger or a constraint name, and that sentence is the only thing that explains itself.
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
}

// The columns the menu needs, which is everything except the large half. Named once because the
// list query and the insert both have to come back in the same shape — a row from one is turned
// into a case by the same function as a row from the other.
const LIST = "id,created_at,width,height,options,note,resolved_at";

// One report, drawn. The outlines are fetched here rather than with the list: they are the
// large half, around eighty kilobytes a row, and a menu of twenty would be two megabytes
// downloaded to show one. Postgres keeps the column compressed out of line, so the list query
// pays nothing for leaving it out.
function reportCase(row) {
  const fn = async () => {
    const [full] = await query(`reports?select=outlines&id=eq.${row.id}`);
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
  // The gallery row this was copied from, or null for a report somebody actually sent. The page
  // offers Delete on the first kind and not the second.
  fn.copiedFrom = copiedFrom(row.note);
  return fn;
}

/**
 * Copy a gallery portrait into the reports table.
 *
 * The queue is the only place reports get looked at, and the only way in was for somebody to
 * press "Looks off?" in the app — so a portrait in the gallery that is visibly wrong could not
 * be put beside the reports of the same fault. This is that way in: paste its address.
 *
 * Done with the anon key, from here, because that is already a public operation: the app's own
 * report button inserts into this table from a stranger's browser. What it must not do is use
 * the app's Supabase client, which attaches `x-browser-id` to every request — `reports` has no
 * such column on purpose, and stamping this machine's id onto a row would be the one thing
 * app/supabase/reports.sql sets out to prevent.
 *
 * The write cannot be taken back from a browser: `anon` holds no delete on `reports`, because a
 * report somebody sent should stay sent. So the order below matters — the address is parsed and
 * the portrait is found and checked before anything is inserted. Removing a copy afterwards is
 * `deleteReport`, which goes through the dev server and refuses anything but a copy.
 *
 * @returns the id of the new report
 */
export async function copyFacet(input) {
  if (!url || !key) throw new Error("VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY were not found");
  const id = facetId(input);
  if (!id) throw new Error(`not a gallery address: ${JSON.stringify((input ?? "").trim().slice(0, 60))}`);

  // Already here? Asked of the table rather than of the menu, which only knows what it fetched
  // when the page loaded — and another browser may have copied one since.
  //
  // The query narrows by the id and `copiedFrom` decides, rather than the pattern trying to spell
  // the whole note: a stranger who pasted their own gallery link into the report box would match
  // the first and not the second, so a real report cannot block a copy of that portrait. It also
  // means the note's wording lives in one place and this does not break when it changes.
  const seen = (await query(`reports?select=id,note&note=ilike.*${id}*`)).find((r) => copiedFrom(r.note) === id);
  if (seen) throw new Error(`already copied, as report ${seen.id}`);

  // The eight columns `recordColumns` returns, named rather than `*`: the two tables differ, and
  // asking for everything would fetch `browser_id` into a page that has no business holding it.
  const [row] = await query(`facets?select=version,width,height,inset,seed,options,pieces,outlines&id=eq.${id}`);
  if (!row) throw new Error(`no portrait ${id} in the gallery — a report id will not do`);

  // The readable version of the constraints on the way in. Postgres would refuse the same row,
  // by constraint name, after the bytes had been sent.
  const wrong = validateRecord(row);
  if (wrong) throw new Error(wrong);

  // `recordColumns` is the only place the column list is spelled, which is what keeps
  // `browser_id` and `palette_domain` out of this: the first must not travel, and the second is
  // not a column here at all — `replayPanels` recomputes it from the outlines.
  //
  // `select` on the insert as well as `return=representation`, or the row comes back with the
  // ninety kilobytes of outlines it was just handed.
  const [made] = await query(`reports?select=${LIST}`, {
    method: "POST",
    headers: {"content-type": "application/json", Prefer: "return=representation"},
    body: JSON.stringify({...recordColumns(row), note: copiedNote(id)}),
  });
  if (!made) throw new Error("the report was not written");
  await remember(made);
  return made.id;
}

/**
 * Remove a report, which only ever means removing a copy.
 *
 * Through the dev server, like `setResolved`: the service key is what gets round row-level
 * security, and the endpoint refuses any row whose note does not carry the copied marker. So
 * this cannot delete a report somebody sent, which is what reports.sql means by a row, once
 * sent, staying.
 */
export async function deleteReport(id) {
  await post("/report/delete", {id});
  if (!loaded) return;
  const cases = await loaded.catch(() => null);
  if (cases) delete cases[id];
}

// Puts a row the table has just accepted into the menu, without going back to the table for a
// list it would only rebuild from rows we are already holding.
//
// The new case goes at the *front*. The list is newest first and a copy is the newest report
// there is, and `options()` sorts stably by resolved alone, so insertion order is what decides
// the rest. Object keys cannot be prepended to, so the memo is replaced rather than mutated —
// which is safe only because the page always reads it back through `fill()`.
async function remember(row) {
  // Nothing fetched yet: the first fetch will include it, so there is nothing to do.
  if (!loaded) return;
  const cases = await loaded.catch(() => null);
  // A memo holding an explanation is not a list to append to — hanging a real report off
  // "the reports could not be fetched" would be a lie. Thrown away instead, so the next switch
  // into the category asks again and answers honestly.
  if (!cases || cases.unavailable || cases.noCredentials) {
    loaded = null;
    return;
  }
  // The table is not empty any more.
  delete cases.noReports;
  loaded = Promise.resolve({[row.id]: reportCase(row), ...cases});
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
  const answer = await post("/report/resolve", {id, resolved});
  return answer.resolved;
}

// One of the dev server's own endpoints, which is where anything needing the service key goes.
async function post(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify(body),
  });
  // The dev server answers JSON for both outcomes, but a middleware that threw before reaching
  // ours would answer HTML — so a body that will not parse is reported as the status it came
  // with rather than as a JSON syntax error from somewhere unexplained.
  const answer = await response.json().catch(() => ({ok: false, error: `${response.status} ${response.statusText}`}));
  if (!answer.ok) throw new Error(answer.error);
  return answer;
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
  const rows = await query(`reports?select=${LIST}&order=created_at.desc`);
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
