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
import {toRecord} from "../app/src/lib/record.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(root, "test/fixtures");

// What each example is called in the app, which is not what the fixture is called.
//
// A fixture name is an identity: it names a file, a dev-page case, and a row in the replay
// suite, and renaming one churns all three for no gain. What the app needs is a slug for the
// URL and a label to read, and those want to say what is in the picture — `portraitWoolhat`
// says neither.
//
// Named from the regions the geometry actually holds rather than from the photographs. Mostly
// that confirms the old names; the exception is `portraitMan`, which named the person instead
// of a feature. What distinguishes it is short hair with both ears showing, so it says that.
const NAMES = {
  portraitBeanie: ["beanie", "Beanie"],
  portraitBeard: ["beard", "Beard"],
  portraitCurls: ["curls", "Curls"],
  portraitFleece: ["fleece", "Fleece and glasses"],
  portraitGlasses: ["glasses", "Glasses"],
  portraitLongHair: ["long-hair", "Long hair"],
  portraitPair: ["pair", "Two faces"],
  portraitMan: ["short-hair", "Short hair"],
  portraitProfile: ["profile", "Profile"],
  portraitVeil: ["veil", "Veil"],
  portraitWoolhat: ["wool-hat", "Wool hat"],
};

// portraitCurls: thirteen large shapes at close to square. Few and big is what matters for the
// front page — each piece can be followed as it arrives, where the veil's twenty-seven come in
// as a swarm — and the aspect sits in a hero box without pushing the buttons off a phone.
// Named by fixture, since that is what this reads from disk.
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
  const [slug, label] = NAMES[name];
  return {
    name: slug,
    label,
    fixture: name,
    width: record.width,
    height: record.height,
    pieces: record.pieces,
    paletteDomain: record.palette_domain,
  };
}

// Only the fixtures named above, rather than everything in the folder.
//
// This used to bake every `*.outline.json` it found and fall back to the fixture name when
// `NAMES` had no entry, which quietly made the fixtures folder a publishing queue: whatever
// anyone saved there next appeared on the archive page, under its bare fixture name. Some of
// the fixtures are now other people's reported pictures, kept so the suite can replay a bug
// somebody hit, and those are nobody's examples. An example is a thing chosen to be shown, so
// it is chosen here.
const names = readdirSync(FIXTURES)
  .filter((file) => file.endsWith(".outline.json"))
  .map((file) => file.slice(0, -".outline.json".length))
  .filter((name) => NAMES[name])
  .sort();

const examples = names.map(bake);
const write = (file, value) => {
  const text = `${JSON.stringify(value)}\n`;
  writeFileSync(join(root, "app/src", file), text);
  return (text.length / 1024).toFixed(1);
};

console.log(`app/src/examples.json  ${examples.length} examples  ${write("examples.json", examples)} KB`);

const chosen = examples.find((e) => e.fixture === hero);
if (!chosen) {
  console.error(`no fixture named ${hero}`);
  process.exit(1);
}
console.log(
  `app/src/demo.json      ${chosen.fixture}  ${chosen.pieces.length} shapes  ${write("demo.json", chosen)} KB`,
);
