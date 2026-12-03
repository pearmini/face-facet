// Reads the "Looks off?" reports.
//
//   node script/reports.js    -- list them, newest first
//
// Listing only — there is no command that writes one to disk. The dev page fetches the reports
// and draws them, so nothing here puts a copy of somebody's face geometry in the repository.
//
// `reports` is readable through the anon key, the same as `facets` — see app/supabase/reports.sql
// for what that means and why it was changed. So this needs no credential of its own: it reads
// the same two variables the app uses, out of app/.env.local.
//
// A report holds no photograph and nothing identifying its sender. What it holds is the traced
// outlines, which `facePieces` replays to exactly the picture somebody was complaining about,
// and whatever they typed in the box.
import {existsSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, "app", ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error("missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in app/.env.local");
  console.error("see app/.env.example");
  process.exit(1);
}

// Plain REST. @supabase/supabase-js is a dependency of the app workspace, not of the root, so
// importing it here works only while npm happens to hoist it — and the client's job is auth,
// realtime and storage, none of which one GET needs.
async function query(search) {
  const response = await fetch(`${url}/rest/v1/reports?${search}`, {
    headers: {apikey: key, Authorization: `Bearer ${key}`},
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
}

// The list never asks for `outlines`. It is the large half — a hundred kilobytes a row — and
// Postgres keeps it compressed out of line, so a column nobody selects costs this query
// nothing. Nothing here asks for it at all — the dev page fetches the outlines itself, one
// report at a time, when a case is opened.
const columns = "id,created_at,width,height,note,pieces,resolved_at";

const [command = "list"] = process.argv.slice(2);

if (command === "list") {
  const data = await query(`select=${columns}&order=created_at.desc`);
  if (!data.length) {
    console.log("no reports yet.");
    process.exit(0);
  }
  console.log(`${data.length} report(s)\n`);
  for (const row of data) {
    const when = new Date(row.created_at).toISOString().replace("T", " ").slice(0, 16);
    const size = `${row.width}x${row.height}`;
    // Resolved ones are listed too, marked rather than filtered: a report you have dealt with
    // is how you check you were right to.
    const mark = row.resolved_at ? "  [resolved]" : "";
    console.log(`${row.id}  ${when}  ${size.padEnd(9)} ${String(row.pieces.length).padStart(2)} pieces${mark}`);
    // Somebody else's sentence, printed as a quoted string rather than raw: it is free text
    // from a stranger and may hold newlines or anything else.
    console.log(`  ${row.note ? JSON.stringify(row.note) : "(no note)"}`);
  }
} else {
  throw new Error(`unknown command: ${command}`);
}
