// Checks that a composite of baked watercolour sprites is the picture the page draws.
//
//   node script/sprite-check.js [--shot file.png]
//
// The app flies bitmaps rather than live SVG, for reasons set out in app/src/watercolorSprites.js.
// The reason that is acceptable is that the landed picture is supposed to be identical to
// `renderWatercolor`'s, not merely similar — so this opens test/sprites.html, which replays every
// fixture through `facePieces`, draws it both ways, and compares the pixels.
//
// No models and no photographs are involved: the fixtures hold the traced outlines, and
// everything below them is arithmetic. A run takes seconds, unlike `npm run shoot`.
import {resolve} from "node:path";
import {createServer} from "vite";
import {chromium} from "playwright";
import {GEOMETRY} from "../src/shapes.js";

// What counts as the same picture.
//
// Not bit-exactness, which is unreachable: the two paths composite through different machinery —
// CSS `mix-blend-mode` over a rasterized document on one side, canvas `multiply` over bitmaps on
// the other — and the wash finishes with an alpha curve of `19 -9`, near enough vertical that a
// hair's disagreement in coverage flips a pixel outright. Every isolated disagreement therefore
// reads as a swing of 200-odd, so `worst` measures nothing but the steepness of that curve and
// is reported rather than judged.
//
// `solid` is the real test, because a real fault differs in kind AND in dimension. Two things
// make pixels differ here. One is a hairline along a wash edge that runs nearly parallel to the
// pixel grid — a whole row at the same point on that curve, flipping together; harmless, and
// unavoidable while the two paths composite through different machinery. The other is a piece in
// the wrong place, missing, or recoloured, which is an area. `solid` counts only pixels whose
// four orthogonal neighbours also differ, so a one-pixel hairline scores zero however long it
// runs, while `sliver` — the smallest piece the library keeps, a thousandth of the picture —
// would score hundreds.
const LIMITS = {
  mean: 0.2,
  // As a share of the picture, not a flat count, and taken from the constant the library
  // already has rather than written out again: `sliver` is the smallest a piece may be before
  // it is dropped. A quarter of that is the allowance here, so the check fails long before
  // anything the library would actually draw could go missing, while leaving room for a
  // hairline to thicken to two or three pixels where an edge runs flat. Read rather than
  // copied, because a copy would go on allowing a quarter of the old `sliver` the day it moved.
  solidShare: GEOMETRY.sliver / 4,
};

const shotAt = process.argv.indexOf("--shot");
const shot = shotAt === -1 ? null : resolve(process.argv[shotAt + 1]);

// No `root` of its own: the config at the top of the repository points Vite at test/.
const server = await createServer({logLevel: "warn"});
await server.listen();
const {port} = server.config.server;
const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 1400, height: 1000}});
page.on("console", (message) => {
  if (message.type() === "error") console.error("page error:", message.text());
});

let failed = false;
try {
  await page.goto(`http://localhost:${port}/sprites.html`, {waitUntil: "load"});
  await page.waitForFunction(() => window.__spriteCheck, null, {timeout: 120000});
  const results = await page.evaluate(() => window.__spriteCheck);

  for (const r of results) {
    const allowed = Math.round(r.pixels * LIMITS.solidShare);
    const bad = r.mean > LIMITS.mean || r.solid > allowed;
    if (bad) failed = true;
    console.log(
      `${bad ? "FAIL" : "ok  "} ${r.name.padEnd(18)} ${String(r.pieces).padStart(3)} shapes  ` +
        `mean ${r.mean.toFixed(3)}  >8 ${(r.over8 * 100).toFixed(3)}%  ` +
        `solid ${String(r.solid).padStart(5)}/${allowed}  (worst ${r.worst})`,
    );
  }
  if (shot) {
    await page.screenshot({path: shot, fullPage: true});
    console.log(shot);
  }
  console.log(
    failed
      ? `\nsome cases are outside the limits (mean<=${LIMITS.mean}, solid<=${LIMITS.solidShare * 100}% of the picture)`
      : `\nall ${results.length} cases match`,
  );
} finally {
  await browser.close();
  await server.close();
}

process.exit(failed ? 1 : 0);
