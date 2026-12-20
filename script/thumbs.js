// Paints the gallery's missing thumbnails.
//
//   node script/thumbs.js            -- say what is missing, write nothing
//   node script/thumbs.js --write    -- paint them, upload them, fill the column
//
// A card used to be an `<svg>` carrying a turbulence wash per piece, rebuilt in every visitor's
// browser on every visit. Rows written from now on arrive with a thumbnail, painted in the
// browser that saved them. This is for the ones written before that — and for any whose upload
// failed, since a thumbnail is allowed to fail without costing somebody their portrait.
//
// It paints with the same `watercolor()` the app and the SVG download use, in a real Chromium,
// because the picture is made of SVG filters: four-octave `feTurbulence` through a displacement
// map. Node has no renderer for that, and the ones that claim to disagree with the browser in
// exactly the way that matters here — the texture.
//
// `outlines` is never read and never written. Neither is any other column: this fills
// `thumb_url` where it is null and touches nothing else, so it is safe to run twice and cheap
// to run often. Re-running picks up only what is still missing.
import {existsSync, readFileSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, "app", ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.VITE_SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY;
// Reading is public; writing is not. `facets` grants the anon key select, insert and delete and
// deliberately no update, so filling a column on an existing row is not something a browser can
// do — which is the whole reason the app uploads the thumbnail BEFORE inserting. Here the
// service key goes round row-level security, which is why it lives only in app/.env.local, is
// never bundled, and is asked for only when this is actually about to write.
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;

const write = process.argv.includes("--write");
const SIZE = 480;
const BUCKET = "thumbs";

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

// Only what a picture needs. `outlines` is ninety kilobytes a row and has no business here.
const COLUMNS = "id,width,height,pieces,palette_domain";
const response = await fetch(`${url}/rest/v1/facets?select=${COLUMNS}&thumb_url=is.null&order=created_at.desc`, {
  headers: headers(anon),
});
if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
const rows = await response.json();

if (!rows.length) {
  console.log("every portrait already has a thumbnail.");
  process.exit(0);
}
console.log(`${rows.length} portrait${rows.length === 1 ? "" : "s"} with no thumbnail.`);
if (!write) {
  console.log("");
  console.log("nothing written. re-run with --write to paint and upload them.");
  process.exit(0);
}

const browser = await chromium.launch();
const page = await browser.newPage();
// A blank page and the one module, injected as SOURCE rather than linked. `shared/watercolor.js`
// imports nothing, which is what makes this possible without building or serving the app — but
// a blank page has an opaque origin, so a `<script type="module" src="file://...">` is refused
// before it runs. Inline is not: the `export` keywords in an inline module go nowhere, and the
// line appended below runs in that same module scope, where `watercolor` is just in scope.
await page.goto("about:blank");
await page.addScriptTag({
  type: "module",
  content: `${readFileSync(join(root, "shared", "watercolor.js"), "utf8")}\nwindow.__watercolor = watercolor;`,
});
await page.waitForFunction(() => typeof window.__watercolor === "function");

let done = 0;
let failed = 0;
for (const row of rows) {
  try {
    // Painted in the page and handed back as base64. The same crop the card asks for, and
    // `pad: 0` because `watercolor` pads by 24 for the download and a padded thumbnail would
    // sit smaller inside its square than the drawing it replaces.
    const base64 = await page.evaluate(
      async ({card, size}) => {
        const svg = window.__watercolor(card.pieces, {
          width: card.width,
          height: card.height,
          domain: Array.isArray(card.palette_domain) ? card.palette_domain : undefined,
          pad: 0,
        });
        svg.setAttribute("preserveAspectRatio", "xMidYMin slice");
        svg.setAttribute("width", size);
        svg.setAttribute("height", size);
        const image = new Image();
        await new Promise((ok, bad) => {
          image.onload = ok;
          image.onerror = () => bad(new Error("could not be rasterized"));
          image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
        });
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        canvas.getContext("2d").drawImage(image, 0, 0, size, size);
        return canvas.toDataURL("image/webp", 0.85).split(",")[1];
      },
      {card: row, size: SIZE},
    );

    const bytes = Buffer.from(base64, "base64");
    // Named after the row, unlike the app's, which cannot be: there the row does not exist yet.
    // Here it does, and a name that says which portrait it belongs to makes the sweep obvious.
    const path = `${row.id}.webp`;
    const put = await fetch(`${url}/storage/v1/object/${BUCKET}/${path}`, {
      method: "POST",
      headers: headers(service, {"Content-Type": "image/webp", "x-upsert": "true"}),
      body: bytes,
    });
    if (!put.ok) throw new Error(`upload ${put.status} ${await put.text()}`);

    const publicUrl = `${url}/storage/v1/object/public/${BUCKET}/${path}`;
    const patch = await fetch(`${url}/rest/v1/facets?id=eq.${row.id}`, {
      method: "PATCH",
      headers: headers(service, {"Content-Type": "application/json", Prefer: "return=minimal"}),
      body: JSON.stringify({thumb_url: publicUrl}),
    });
    if (!patch.ok) throw new Error(`patch ${patch.status} ${await patch.text()}`);

    done += 1;
    console.log(`  ${row.id}  ${String(Math.round(bytes.length / 1024)).padStart(3)} KB`);
  } catch (error) {
    // One bad row must not stop the rest: a portrait with a malformed piece is exactly the kind
    // of thing that is in a public table, and it keeps its SVG card either way.
    failed += 1;
    console.log(`  ${row.id}  skipped — ${error.message}`);
  }
}

await browser.close();
console.log("");
console.log(`${done} painted, ${failed} skipped.`);
