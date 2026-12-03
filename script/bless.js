// Accepts the picture the pipeline draws now as the one the fixtures expect.
//
//   node script/bless.js [case]
//
// Rewrites <case>.expected.json from <case>.outline.json, leaving the outlines alone. That is a
// fair thing to do only because the replay is arithmetic: recomputing here gives what the browser
// that saved the fixture would give, so nothing is being quietly substituted. Run it once a
// change to the drawing has been looked at and accepted, never to make a red suite green.
//
// It does not give back exactly the browser's bytes. `Math.hypot`, `atan2`, `cos` and `sin` are
// implementation-defined, so two engines differ in the last bit — around 1e-13 of a pixel, far
// inside what the suite allows, but enough that every number here is rewritten. Pressing Save in
// the browser again is the better move where that is convenient; this is for when it is not.

import {existsSync, readFileSync, readdirSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {facePieces} from "../src/shapes.js";
import {toFixture, toText} from "../test/fixture.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures");

const only = process.argv[2];
const names = readdirSync(FIXTURES)
  .filter((file) => file.endsWith(".outline.json"))
  .map((file) => file.slice(0, -".outline.json".length))
  .filter((name) => !only || name === only)
  .sort();

if (!names.length) {
  console.error(only ? `no fixture for ${only}` : "no fixtures in test/fixtures");
  process.exit(1);
}

for (const name of names) {
  const outline = JSON.parse(readFileSync(join(FIXTURES, `${name}.outline.json`), "utf8"));
  const options = outline.options ?? {};
  const played = facePieces(outline, options);
  const replayed = {...played.stages, pieces: played.pieces, notes: played.notes};
  // The outlines go back in untouched, so `toFixture` writes the same file it would have.
  const {expected} = toFixture(name, {
    file: outline.file,
    options: outline.options,
    result: {...replayed, outlines: outline, landmarks: outline.landmarks},
  });
  const path = join(FIXTURES, `${name}.expected.json`);
  const text = toText(expected);
  // An outline whose expected half is missing is exactly the case this is for, so the old
  // contents are read only if there are any.
  const before = existsSync(path) ? readFileSync(path, "utf8") : null;
  writeFileSync(path, text);
  const size = `${(text.length / 1024).toFixed(1)} KB`;
  console.log(
    `${name}: ${before === null ? `written (${size})` : before === text ? "unchanged" : `rewritten (${size})`}`,
  );
}
