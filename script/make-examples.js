// Bakes the fixtures into the static data the app ships with.
//
//   node script/make-examples.js [heroCase]
//
// Two files, from one source so they cannot disagree:
//
//   app/src/examples.json — every fixture, shown on the archive page so it has something in it
//                           before anyone has added anything, and works with no backend at all
//   app/src/demo.json     — the one that loops on the front page
//
// Pieces, not outlines. The outlines are what `faceShapes` replays and run to 90-180KB each;
// the pieces are what gets drawn and come to about two. Ten of those is twenty kilobytes, which
// can sit in the bundle — where bio-glyph's 3.7MB of bundled archive could not, and made every
// visitor download four hundred other people's faces before seeing anything.

import {readFileSync, readdirSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {faceShapes} from "../src/shapes.js";
import {domainOf} from "../shared/watercolor.js";
import {toRecord} from "../app/src/lib/record.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(root, "test/fixtures");

// portraitCurls: thirteen large shapes at close to square. Few and big is what matters for the
// front page — each piece can be followed as it arrives, where the veil's twenty-seven come in
// as a swarm — and the aspect sits in a hero box without pushing the buttons off a phone.
const hero = process.argv[2] ?? "portraitCurls";

function bake(name) {
  const outline = JSON.parse(readFileSync(join(FIXTURES, `${name}.outline.json`), "utf8"));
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
  return {
    name,
    width: record.width,
    height: record.height,
    pieces: record.pieces,
    paletteDomain: domainOf(triangles),
  };
}

const names = readdirSync(FIXTURES)
  .filter((file) => file.endsWith(".outline.json"))
  .map((file) => file.slice(0, -".outline.json".length))
  .sort();

const examples = names.map(bake);
const write = (file, value) => {
  const text = `${JSON.stringify(value)}\n`;
  writeFileSync(join(root, "app/src", file), text);
  return (text.length / 1024).toFixed(1);
};

console.log(`app/src/examples.json  ${examples.length} examples  ${write("examples.json", examples)} KB`);

const chosen = examples.find((e) => e.name === hero);
if (!chosen) {
  console.error(`no fixture named ${hero}`);
  process.exit(1);
}
console.log(`app/src/demo.json      ${chosen.name}  ${chosen.pieces.length} shapes  ${write("demo.json", chosen)} KB`);
