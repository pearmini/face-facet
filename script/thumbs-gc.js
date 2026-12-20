// Deletes thumbnails no portrait points at.
//
//   node script/thumbs-gc.js            -- say what is orphaned, delete nothing
//   node script/thumbs-gc.js --write    -- delete them
//
// Removing a portrait deletes the row and leaves the image. That is not an oversight: the
// browser holds the anon key, the `thumbs` policy lets it insert and nothing else, and a delete
// policy loose enough to let somebody remove their own card would let anybody remove anybody's
// — storage has no `browser_id` to check against. So the orphan is accepted and swept here,
// with the service key, which is the one thing that can tell the difference.
//
// Each one costs about eleven kilobytes, so this is housekeeping rather than urgent.
import {existsSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, "app", ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.VITE_SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const write = process.argv.includes("--write");
const BUCKET = "thumbs";
// One page for both halves: PostgREST's default `max-rows` and the storage list limit.
const PAGE = 100;
// How long a thumbnail is left alone before it can be called an orphan. See the cutoff below.
const GRACE = 60 * 60 * 1000;

if (!url || !anon) {
  console.error("missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in app/.env.local");
  process.exit(1);
}
if (!service) {
  console.error("needs SUPABASE_SERVICE_ROLE_KEY in app/.env.local — listing a bucket is not public.");
  process.exit(1);
}

function headers(key, extra) {
  return {apikey: key, Authorization: `Bearer ${key}`, ...extra};
}

// Every URL the table points at. Rows whose `thumb_url` is null point at nothing and are no
// reason to keep a file.
//
// PAGED, and that is the whole safety of this script. PostgREST caps a response at its
// `max-rows` — 1,000 by default — and says so only in the Content-Range header. One unpaged
// request would therefore hand back a short list of claimed names on a gallery past that
// size, and every row beyond the cap would look like an orphan: `--write` would delete live
// thumbnails, and nothing could put them back, because there is no update policy to rewrite
// the rows and `thumbs.js` only fills nulls.
const claimed = new Set();
for (let from = 0; ; from += PAGE) {
  const rows = await fetch(`${url}/rest/v1/facets?select=thumb_url&thumb_url=not.is.null&order=created_at.asc,id.asc`, {
    headers: headers(anon, {Range: `${from}-${from + PAGE - 1}`, "Range-Unit": "items"}),
  });
  if (!rows.ok) throw new Error(`${rows.status} ${await rows.text()}`);
  const batch = await rows.json();
  for (const row of batch) claimed.add(row.thumb_url.split("/").pop());
  if (batch.length < PAGE) break;
}

// Paged, because a bucket is not a small thing after a few shows.
const objects = [];
for (let offset = 0; ; offset += PAGE) {
  const page = await fetch(`${url}/storage/v1/object/list/${BUCKET}`, {
    method: "POST",
    headers: headers(service, {"Content-Type": "application/json"}),
    body: JSON.stringify({prefix: "", limit: PAGE, offset}),
  });
  if (!page.ok) throw new Error(`${page.status} ${await page.text()}`);
  const batch = await page.json();
  objects.push(...batch.map((o) => ({name: o.name, created: Date.parse(o.created_at)})));
  if (batch.length < PAGE) break;
}

// Old enough to judge. The app uploads the picture BEFORE inserting the row — it has to, there
// being no update policy — so between those two requests a thumbnail exists that no row claims
// yet. Sweeping in that window deletes the picture of a portrait that is about to be saved,
// and the row then points at nothing for ever: there is no second write to repair it with, and
// `thumbs.js` only paints rows whose `thumb_url` is null, not rows whose URL is dead.
//
// A file whose timestamp will not parse comes out NaN, and `NaN < cutoff` is false, so it
// counts as too recent and is left alone. That is the direction to fail in.
const cutoff = Date.now() - GRACE;
const young = objects.filter((o) => !claimed.has(o.name) && !(o.created < cutoff)).length;
const orphans = objects.filter((o) => !claimed.has(o.name) && o.created < cutoff).map((o) => o.name);
console.log(
  `${objects.length} in the bucket, ${claimed.size} claimed by a row, ${orphans.length} orphaned` +
    (young ? `, ${young} too recent to judge (uploaded in the last hour)` : "") +
    ".",
);

if (!orphans.length) process.exit(0);
for (const name of orphans) console.log(`  ${name}`);

if (!write) {
  console.log("");
  console.log("nothing deleted. re-run with --write to remove them.");
  process.exit(0);
}

const gone = await fetch(`${url}/storage/v1/object/${BUCKET}`, {
  method: "DELETE",
  headers: headers(service, {"Content-Type": "application/json"}),
  body: JSON.stringify({prefixes: orphans}),
});
if (!gone.ok) throw new Error(`${gone.status} ${await gone.text()}`);
console.log("");
console.log(`${orphans.length} deleted.`);
