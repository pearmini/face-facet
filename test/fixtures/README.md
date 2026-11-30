# Fixtures

A saved case: the outlines one browser traced from a photograph, and everything the pipeline
then made of them.

`<case>.outline.json` is the input — the regions as plain geometry, the last thing the models
produce. `<case>.expected.json` is what the pipeline drew from it: lobes, placements, shapes and
pieces.

**These are written by the Save button on the dev page and by nothing else.** Both models run in
the browser and neither agrees with itself across machines — the segmenter's lobes "appear and
vanish between one machine and the next" (`src/segments.js`) — so a fixture is only worth having
if it records the outlines of the browser whose picture is being discussed. No Node script
traces one; `script/shoot.js` only takes screenshots, into `shots/`, which is not checked in.

`npm run bless` does rewrite the `expected` half, but from outlines already saved here — it
never writes an `outline.json`. Use it when a change to the drawing has been accepted and you
would rather not press Save ten times; pressing Save is still the more faithful of the two.

To save one: `npm run dev`, open a case, press Save.

Then `npm test` replays the outlines and checks them, and `npm run report` prints the numbers for
every case at once. Nothing below the tracing step touches a model or an image, so the replay
gives the same picture anywhere — which is what makes a bug seen in one browser something
another machine can measure.
