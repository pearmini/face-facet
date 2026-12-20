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
const rows = await fetch(`${url}/rest/v1/facets?select=thumb_url&thumb_url=not.is.null`, {headers: headers(anon)});
if (!rows.ok) throw new Error(`${rows.status} ${await rows.text()}`);
const claimed = new Set((await rows.json()).map((r) => r.thumb_url.split("/").pop()));

// Paged, because a bucket is not a small thing after a few shows.
const names = [];
for (let offset = 0; ; offset += 100) {
  const page = await fetch(`${url}/storage/v1/object/list/${BUCKET}`, {
    method: "POST",
    headers: headers(service, {"Content-Type": "application/json"}),
    body: JSON.stringify({prefix: "", limit: 100, offset}),
  });
  if (!page.ok) throw new Error(`${page.status} ${await page.text()}`);
  const batch = await page.json();
  names.push(...batch.map((o) => o.name));
  if (batch.length < 100) break;
}

const orphans = names.filter((name) => !claimed.has(name));
console.log(`${names.length} in the bucket, ${claimed.size} claimed by a row, ${orphans.length} orphaned.`);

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
