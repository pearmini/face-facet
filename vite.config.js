import {mkdirSync, writeFileSync} from "node:fs";
import {join, resolve} from "node:path";
import {defineConfig, loadEnv} from "vite";
import {recordColumns, validateRecord} from "./app/src/lib/record.js";
import {copiedNote, UUID} from "./shared/reports.js";

const FIXTURES = resolve(import.meta.dirname, "test/fixtures");

// Only from the dev page itself. A dev server answers on localhost to whatever is running in
// the browser, so without this any other page open at the time could post to these endpoints —
// overwrite a fixture, or reach the table with a key the browser is not supposed to hold.
function sameOrigin(request) {
  const from = request.headers.origin;
  return !from || from === `http://${request.headers.host}` || from === `https://${request.headers.host}`;
}

// A JSON body, decoded as one stream rather than chunk by chunk. A fixture runs to a couple of
// hundred kilobytes and arrives in pieces, and a character split across two of them comes back
// as U+FFFD if each piece is turned into text on its own — the notes are full of em dashes, so
// a fixture would be saved quietly corrupted.
function readBody(request) {
  return new Promise((ok, fail) => {
    request.setEncoding("utf8");
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("error", fail);
    request.on("end", () => ok(body));
  });
}

// One endpoint, one shape: check the origin, read JSON, answer JSON, and turn a thrown message
// into a 400 rather than letting it hang the page waiting for a body that never comes.
function endpoint(path, handle) {
  return (server) => {
    server.middlewares.use(path, async (request, response, next) => {
      if (request.method !== "POST") return next();
      response.setHeader("content-type", "application/json");
      if (!sameOrigin(request)) {
        response.statusCode = 403;
        return response.end(JSON.stringify({ok: false, error: `not from this page: ${request.headers.origin}`}));
      }
      try {
        const answer = await handle(JSON.parse(await readBody(request)), server);
        response.end(JSON.stringify({ok: true, ...answer}));
      } catch (error) {
        response.statusCode = 400;
        response.end(JSON.stringify({ok: false, error: error.message}));
      }
    });
  };
}

// Lets the Save button on the dev page write a fixture into the repository.
//
// The page is the only thing that can produce one. Both models run in the browser, and their
// answers depend on the machine — so the outlines a fixture records are the outlines of
// whoever clicked the button, which is exactly the point. Nothing on the Node side ever writes
// one from a photograph: `script/shoot.js` only takes screenshots. `script/bless.js` does
// rewrite the expected half of a fixture, but it recomputes it from outlines already saved
// here rather than tracing a picture of its own.
function saveFixture() {
  return {
    name: "save-fixture",
    configureServer: endpoint("/fixture", ({name, files}) => {
      // The name arrives from a page and is about to name a file, so it is checked rather
      // than trusted: a case is a JavaScript export name and cannot hold a slash or a dot.
      if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) throw new Error(`not a case name: ${JSON.stringify(name)}`);
      mkdirSync(FIXTURES, {recursive: true});
      const written = [];
      for (const [suffix, text] of Object.entries(files)) {
        if (!/^[a-z]+\.json$/.test(suffix)) throw new Error(`not a fixture file: ${JSON.stringify(suffix)}`);
        if (typeof text !== "string") throw new Error(`${suffix} is not text`);
        const path = join(FIXTURES, `${name}.${suffix}`);
        writeFileSync(path, text);
        written.push({file: `test/fixtures/${name}.${suffix}`, bytes: text.length});
      }
      console.log(`saved ${written.map((d) => `${d.file} (${(d.bytes / 1024).toFixed(1)} KB)`).join(", ")}`);
      return {written};
    }),
  };
}

// Lets the Resolve button on the dev page mark a report dealt with.
//
// This is the one write in the repository that needs the service key, and the reason it lives
// in the dev server rather than in the page is that the page cannot be trusted with the key.
// `reports` grants anon select and insert and no update at all, deliberately — the anon key
// ships inside the JavaScript at facet.bairui.dev, so an update grant would let anyone who
// opens the site mark every report resolved and empty the queue of things to look at. The
// service key goes round row-level security instead, and it stays on this side of the wire:
// read from app/.env.local, never given a VITE_ prefix, so Vite cannot put it in a bundle.
//
// Only `resolved_at` is written, spelled out rather than taken from the body, so this endpoint
// cannot be asked to rewrite a note or a set of outlines. It is triage and nothing else.
// The project URL and the service key, read past the `VITE_` prefix — that prefix is exactly
// what keeps the key out of the browser, so the server side has to ask for the whole env.
function credentials(server) {
  const env = loadEnv(server.config.mode, server.config.envDir, "");
  const url = env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) throw new Error("missing VITE_SUPABASE_URL in app/.env.local");
  if (!key) throw new Error("this needs SUPABASE_SERVICE_ROLE_KEY in app/.env.local");
  return {url, headers: {apikey: key, Authorization: `Bearer ${key}`, "content-type": "application/json"}};
}

// An id from a page, about to be pasted into a URL. Checked rather than trusted, and against
// the shape of a uuid rather than merely escaped.
function reportId(id, what = "report id") {
  if (!UUID.test(id ?? "")) throw new Error(`not a ${what}: ${JSON.stringify(id)}`);
  return id;
}

// The columns the dev page's menu needs: everything but the large half. Spelled here as well as
// in looksoff.js because a copied row has to come back in the shape the list query returns.
const LIST = "id,created_at,width,height,options,note,resolved_at,copied_from";

async function ask(url, path, options) {
  const answer = await fetch(`${url}/rest/v1/${path}`, options);
  if (!answer.ok) throw new Error(`${answer.status} ${await answer.text()}`);
  return answer.json();
}

function resolveReport() {
  return {
    name: "resolve-report",
    configureServer: endpoint("/report/resolve", async ({id, resolved}, server) => {
      const {url, headers} = credentials(server);
      const at = resolved ? new Date().toISOString() : null;
      // `return=representation` so a row that matched nothing is caught here rather than
      // reported as a success the page then draws as resolved.
      const [row] = await ask(url, `reports?id=eq.${reportId(id)}`, {
        method: "PATCH",
        headers: {...headers, Prefer: "return=representation"},
        body: JSON.stringify({resolved_at: at}),
      });
      if (!row) throw new Error(`no report ${id}`);
      console.log(`${resolved ? "resolved" : "reopened"} report ${id}`);
      return {resolved: Boolean(row.resolved_at), resolvedAt: row.resolved_at};
    }),
  };
}

// Lets the Copy button on the dev page put a gallery portrait into the reports queue.
//
// The insert itself needs no privilege a browser lacks — `reports` grants anon insert, which is
// how the app's own report button works. One column does: `copied_from`, which says this row was
// copied rather than sent, and which the Delete button below acts on. The insert policy forbids
// anon from setting it at all (see app/supabase/reports.sql), so the claim can only be made from
// here, with the service key, and a stranger cannot dress a real report up as a copy.
//
// Which is why the whole copy moved server-side rather than only the one field: the page says
// *which gallery portrait*, and this reads that portrait itself and writes what it found. The
// page is not trusted with the contents, only with the id.
function copyFacet() {
  return {
    name: "copy-facet",
    configureServer: endpoint("/report/copy", async ({facet}, server) => {
      const {url, headers} = credentials(server);
      const id = reportId(facet, "gallery id");

      // Already copied? Exact now that it is a column, where matching on note text was a guess.
      const [seen] = await ask(url, `reports?select=id&copied_from=eq.${id}&limit=1`, {headers});
      if (seen) throw new Error(`already copied, as report ${seen.id}`);

      // The eight columns `recordColumns` returns, named rather than `*`: `browser_id` must not
      // travel into a report and `palette_domain` is not a column there at all.
      const [row] = await ask(
        url,
        `facets?select=version,width,height,inset,seed,options,pieces,outlines&id=eq.${id}`,
        {headers},
      );
      if (!row) throw new Error(`no portrait ${id} in the gallery — a report id will not do`);

      // The readable version of the constraints. Postgres would refuse the same row by
      // constraint name after the bytes had crossed the wire.
      const wrong = validateRecord(row);
      if (wrong) throw new Error(wrong);

      // `recordColumns` is the only place the column list is spelled, which is what keeps
      // `browser_id` out of a copy. `select` on the insert as well as `return=representation`,
      // or the new row comes back carrying the ninety kilobytes it was just handed.
      //
      // The check above and this insert are two round trips with a gap between them, so two
      // copies of the same portrait started together both read nothing and both write. The
      // `reports_copied_once` index refuses the second — see reports.sql — and this turns its
      // `23505` back into the sentence the check would have given, so the race and the ordinary
      // case read the same on the page. The check is the manners; the index is the lock.
      let made;
      try {
        [made] = await ask(url, `reports?select=${LIST}`, {
          method: "POST",
          headers: {...headers, Prefer: "return=representation"},
          body: JSON.stringify({...recordColumns(row), note: copiedNote(id), copied_from: id}),
        });
      } catch (error) {
        if (!String(error.message).includes("23505")) throw error;
        const [other] = await ask(url, `reports?select=id&copied_from=eq.${id}&limit=1`, {headers});
        throw new Error(other ? `already copied, as report ${other.id}` : "already copied");
      }
      if (!made) throw new Error("the report was not written");
      console.log(`copied gallery portrait ${id} as report ${made.id}`);
      return {row: made};
    }),
  };
}

// Lets the Delete button on the dev page remove a report — and only one the dev page put there.
//
// Copying a gallery portrait in is the first way a report can be created by accident: paste the
// wrong id and it is a row in the table. `anon` holds no delete on `reports`, deliberately,
// because a report somebody sent should stay sent, and that is not a rule worth relaxing for the
// convenience of undoing a typo.
//
// So this deletes with the service key and refuses on the note. A row whose note does not begin
// with the copied marker is somebody's own complaint and is not removable here, whatever is
// asked. That guard is the only reason this endpoint is allowed to exist, and the marker lives
// in shared/reports.js so the page that writes it and the server that checks it cannot drift.
function deleteReport() {
  return {
    name: "delete-report",
    configureServer: endpoint("/report/delete", async ({id}, server) => {
      const {url, headers} = credentials(server);
      // Read before deleting, so the decision rests on what the row says rather than on what the
      // page claimed about it — and on `copied_from`, which no browser can set, rather than on
      // the note, which is free text a stranger types and this table serves to anybody.
      const [row] = await ask(url, `reports?select=id,copied_from&id=eq.${reportId(id)}`, {headers});
      if (!row) throw new Error(`no report ${id}`);
      if (!row.copied_from)
        throw new Error(`report ${id} was sent by somebody, not copied from the gallery — it stays`);
      // `select=id` as well as `return=representation`: without it the deleted row comes back
      // whole, which is up to two megabytes of outlines fetched to look at one length.
      const gone = await ask(url, `reports?select=id&id=eq.${id}`, {
        method: "DELETE",
        headers: {...headers, Prefer: "return=representation"},
      });
      if (!gone.length) throw new Error(`report ${id} was not deleted`);
      console.log(`deleted copied report ${id}`);
      return {id};
    }),
  };
}

export default defineConfig({
  root: "test",
  // Where to find .env files. It would otherwise be `root`, which is test/ — so the dev page
  // would need its own copy of the Supabase variables, and a second copy of a key is a second
  // thing to rotate. Pointed at app/ instead, the page and the app read the one file.
  //
  // Only VITE_-prefixed names reach the browser, which is the two the app already publishes in
  // its own bundle: the project URL and the anon key.
  envDir: resolve(import.meta.dirname, "app"),
  plugins: [saveFixture(), resolveReport(), copyFacet(), deleteReport()],
});
