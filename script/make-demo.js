// Bakes one fixture into the example the app shows on its front page.
//
//   node script/make-demo.js [case]
//
// The home page animates a real portrait so somebody arriving can see what this makes before
// they point a camera at themselves. It replays from committed geometry, so there are no models
// to download and nothing to wait for — the example is drawing while the models are still coming
// down in the background.
//
// It writes the PIECES, not the outlines. The outlines are what `faceShapes` replays and run to
// 90-180KB; the pieces are what gets drawn and come to about two. That difference is the whole
// reason this is a build step rather than a fetch: two kilobytes can sit in the bundle, and the
// front page should not spend a hundred on a decoration.
//
// Re-run it if the geometry changes and the example starts to look unlike what the app produces.

import {readFileSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {faceShapes} from "../src/shapes.js";
import {domainOf} from "../shared/watercolor.js";
import {toRecord} from "../app/src/lib/record.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// portraitCurls: thirteen large shapes at close to square. Few and big is what matters for the
// front page — each piece can be followed as it arrives, where the veil's twenty-seven come in
// as a swarm — and the aspect sits in a hero box without pushing the buttons off a phone.
const name = process.argv[2] ?? "portraitCurls";

const outline = JSON.parse(readFileSync(join(root, "test/fixtures", `${name}.outline.json`), "utf8"));
const options = outline.options ?? {};
const {triangles} = faceShapes(outline, options);

const record = toRecord({
  width: outline.width,
  height: outline.height,
  inset: outline.inset,
  options,
  triangles,
  outlines: null,
});

const demo = {
  name,
  width: record.width,
  height: record.height,
  pieces: record.pieces,
  paletteDomain: domainOf(triangles),
};

const path = join(root, "app/src/demo.json");
const text = `${JSON.stringify(demo)}\n`;
writeFileSync(path, text);
console.log(`app/src/demo.json  ${name}  ${demo.pieces.length} shapes  ${(text.length / 1024).toFixed(1)} KB`);
