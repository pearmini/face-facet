// Redraws the gallery from the outlines it already holds.
//
//   node script/rebake.js            -- say what would change, write nothing
//   node script/rebake.js --write    -- apply it
//
// A row keeps two halves. `outlines` is the truth: the traced geometry, the input `faceShapes`
// replays. `pieces` is the drawing made from it, stored because the grid asks for it on every
// card and reading ninety kilobytes of outlines twenty-four times over to show one page would
// not do. So `pieces` is a cache, and a cache that cannot be rebuilt goes wrong quietly: change
// the geometry and the card keeps the old picture for ever, while `/facet/:id` replays the
// outlines and shows the new one. The same portrait, drawn two ways, in two places. That is what
// this is for.
//
// It is the gallery's `npm run bless`, and it carries the same warning. Look at the new drawing
// first and run this once it is accepted — never to make two pages agree without knowing which
// of them is right.
//
// `outlines` is never written. Neither is anything else about a row: not `created_at`, not
// `browser_id`, not the photograph, which was never there. Only the drawing is remade, and only
// for the rows whose drawing actually moved — a row that replays to what it already holds is
// left alone, so this is safe to run twice and cheap to run often.
import {existsSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {faceShapes} from "../src/shapes.js";
import {toRecord} from "../app/src/lib/record.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, "app", ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.VITE_SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY;
// Reading is public; writing is not. `facets` grants the anon key select, insert and delete and
// deliberately no update, so there is no way to rewrite somebody's portrait from a browser — and
// there should not be, because `browser_id` is whatever the client says it is. The service key
// goes round row-level security entirely, which is why it lives only in app/.env.local, is never
// bundled, and is asked for only when this is actually about to write.
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;

const write = process.argv.includes("--write");

if (!url || !anon) {
  console.error("missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in app/.env.local");
  console.error("see app/.env.example");
  process.exit(1);
}
if (write && !service) {
  console.error("--write needs SUPABASE_SERVICE_ROLE_KEY in app/.env.local");
  console.error("");
  console.error("It is the key that goes round row-level security, so it belongs on your");
  console.error("machine and nowhere else. Supabase dashboard > Project Settings > API.");
  process.exit(1);
}

function headers(key, extra) {
  return {apikey: key, Authorization: `Bearer ${key}`, ...extra};
}

// Field order is not a difference. `toRecord` builds its objects in one order and Postgres hands
// `jsonb` back with the keys sorted, so comparing the two as written would call every row
// changed and this would rewrite the lot on its first run.
function same(a, b) {
  const sorted = (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort((p, q) => (p < q ? -1 : 1))
            .map((k) => [k, value[k]]),
        )
      : value;
  return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
}

const lenses = (pieces) => pieces.filter((piece) => piece.thickness).length;

const response = await fetch(`${url}/rest/v1/facets?select=*&order=created_at.desc`, {headers: headers(anon)});
if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
const rows = await response.json();

if (!rows.length) {
  console.log("no portraits in the gallery.");
  process.exit(0);
}

const stale = [];
const broken = [];
for (const row of rows) {
  try {
    const options = row.options ?? {};
    const {triangles} = faceShapes(row.outlines, options);
    // The same function the app writes with, so a rebaked row is byte for byte what the app
    // would have stored had it saved this portrait today.
    const fresh = toRecord({
      width: row.width,
      height: row.height,
      inset: row.inset,
      options,
      triangles,
      outlines: null,
    });
    // `seed` is compared as well as the drawing, because it describes the drawing. `options`
    // holds a seed only when it differs from the default, so a row saved at the default carries
    // no seed of its own and replays at whatever the default is *now* — change `DEFAULTS.seed`
    // and every old portrait is redrawn at the new one while its `seed` column still names the
    // old. Nothing would ever notice: the column is not what gets replayed, so both pages would
    // agree and only the record of how the picture was made would be wrong.
    if (same(fresh.pieces, row.pieces) && same(fresh.palette_domain, row.palette_domain) && fresh.seed === row.seed)
      continue;
    stale.push({row, fresh});
  } catch (error) {
    // One unreplayable row must not take the dry run with it. A row whose outlines `faceShapes`
    // cannot read is exactly what somebody running this needs to be told about, and telling
    // them means getting to the end of the list first.
    broken.push({row, error});
  }
}

const when = (row) => row.created_at.replace("T", " ").slice(0, 16);
for (const {row, fresh} of stale) {
  const pieces = `${row.pieces.length} -> ${fresh.pieces.length} pieces`;
  const was = lenses(row.pieces);
  const now = lenses(fresh.pieces);
  const glasses = was === now ? `${now} lenses` : `${was} -> ${now} lenses`;
  const seed = fresh.seed === row.seed ? "" : `  seed ${row.seed} -> ${fresh.seed}`;
  console.log(`${row.id}  ${when(row)}  ${pieces.padEnd(22)} ${glasses}${seed}`);
}

console.log(`\n${stale.length} of ${rows.length} portrait(s) draw differently now.`);

for (const {row, error} of broken) {
  console.error(`${row.id}  ${when(row)}  cannot be replayed: ${error.message}`);
}
if (broken.length) console.error(`${broken.length} portrait(s) could not be replayed and were left alone.`);

if (!stale.length) process.exit(broken.length ? 1 : 0);

if (!write) {
  console.log("nothing written. Run with --write to apply, once the new drawing has been looked at:");
  console.log("  npm run rebake -- --write");
  process.exit(0);
}

let written = 0;
const refused = [];
for (const {row, fresh} of stale) {
  // The drawing and the seed that describes it. Spelled out as a literal rather than spread
  // from `fresh` so that a field added to a record later cannot start overwriting a column here
  // without somebody deciding it should — `outlines` above all, which is the one thing in the
  // row that cannot be recomputed.
  const patch = {pieces: fresh.pieces, palette_domain: fresh.palette_domain, seed: fresh.seed};
  const result = await fetch(`${url}/rest/v1/facets?id=eq.${encodeURIComponent(row.id)}`, {
    method: "PATCH",
    headers: headers(service, {"content-type": "application/json", Prefer: "return=minimal"}),
    body: JSON.stringify(patch),
  });
  // A refusal stops this row and not the run. Throwing here used to leave the gallery part
  // rewritten with no summary and a bare status code — and there is a real way to earn one: a
  // portrait that now replays to nothing fails `pieces_count`, which is a 400 on that row and
  // says nothing about the twenty behind it.
  if (!result.ok) {
    refused.push({row, why: `${result.status} ${await result.text()}`});
    continue;
  }
  written++;
  console.log(`rebaked ${row.id}`);
}

console.log(`\n${written} portrait(s) rewritten. The outlines were not touched.`);

for (const {row, why} of refused) console.error(`${row.id}  refused: ${why}`);
if (refused.length) {
  console.error(`\n${refused.length} portrait(s) were refused and still hold their old drawing.`);
  // Worth saying rather than leaving to be worked out: nothing here is half-applied, because a
  // row that was rewritten now replays to what it holds and is skipped next time.
  console.error("Fix what they complain about and run this again — the ones that landed are skipped.");
}
if (refused.length || broken.length) process.exit(1);
