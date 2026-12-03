# Fixtures

A saved case: the outlines one browser traced from a photograph, and everything the pipeline
then made of them.

`<case>.outline.json` is the input — the regions as plain geometry, the last thing the models
produce. `<case>.expected.json` is what the pipeline drew from it: lobes, placements, shapes and
pieces.

**These are written by the Save button on the dev page, with the one exception below, and by
nothing else.** Both models run in the browser and neither agrees with itself across machines —
the segmenter's lobes "appear and vanish between one machine and the next"
(`src/segments.js`) — so a fixture is only worth having
if it records the outlines of the browser whose picture is being discussed. No Node script
traces one; `script/shoot.js` only takes screenshots, into `shots/`, which is not checked in.

`npm run bless` does rewrite the `expected` half, but from outlines already saved here — it
never writes an `outline.json`. Use it when a change to the drawing has been accepted and you
would rather not press Save ten times; pressing Save is still the more faithful of the two.

It is not a way to restructure these files. `Math.hypot`, `atan2`, `cos` and `sin` are
implementation-defined, so a bless run rewrites every number it touches by around `1e-13`px even
when nothing about the drawing has changed — which is why renaming a key here was done by
substituting the one line that holds it, and checked by parsing the result against the committed
file. Reach for bless when the picture is meant to change, and for nothing else.

## The shape of a file

`expected.json` is deliberately **flat**: `lobes`, `placements`, `shapes`, `pieces`, `notes` at
the top level. It does not mirror what `facePieces` returns, and is not trying to — `toFixture`
splits one result into two files, filters every shape down to `FIELDS`, parks `landmarks` in the
outline half, and stores no `contours` at all. An object here called `stages` would look like the
API's and hold three of its four members, and a half-mirror is worse than an honest difference.
`test/replay.test.js` flattens the replayed result in one line to meet it.

`version` covers the pair. An outline of one version beside an expected half of another is a
half-updated working tree, and the assertion that both match is there to say so rather than let
the comparison fail somewhere confusing.

To save one: `npm run dev`, open a case **with `&trace=1` in the address**, press Save.

A portrait replays from the fixture it already has unless that parameter is there, so opening one
the ordinary way runs no models and Save is off — the button says so. That is the usual thing to
want: the replay is the geometry `npm test` checks, it draws in about two seconds instead of
thirty, and it is the same on every machine. Tracing is for the two occasions it cannot serve —
making a fixture that does not exist yet or replacing one deliberately, and seeing the
segmentation panel, which needs masks no fixture stores. `node script/shoot.js <case> --trace`
is the same choice from the command line.

Then `npm test` replays the outlines and checks them, and `npm run report` prints the numbers for
every case at once. Nothing below the tracing step touches a model or an image, so the replay
gives the same picture anywhere — which is what makes a bug seen in one browser something
another machine can measure.

## The `report*` cases

The exception. Six of these came from the "Looks off?" table rather than from a photograph here:
each is somebody's traced outlines, sent with a complaint, one of them reading in full "three
circles".

`reportSplitLens`, `reportSliverLens` and `reportMissingLens` are the three ways a pair of
glasses came out wrong — hair cutting a lens in two, a sliver drawn as a third lens, and a lens
lost altogether. `reportWeldedHair` carries three faults at once: two falls of hair drawn welded
together with no seam between them, a stair-stepped five-sided cloth piece at 5% of the picture,
and a horn off the side of the neck. `reportHairOverFace` and `reportCoatOverNeck` are both one
line in `decompose`, which measured a hollow region on the area its rings enclose and then
returned the outer ring alone — so hair that wrapped a face was drawn across it, and a coat was
drawn over a neck. All six are kept so none of it can come back silently; reverting either fix
fails the two newest on the spot, which is what they are for.

What is in them is geometry and nothing else. A report never carried a photograph, the camera
frame was measured and discarded in the browser, and the landmarks are not sent either. The
`regions` are the reporter's; `file` is null because there is no picture to point at, and
`report` names the row they came from.

Their outlines are a browser's, like every other fixture here. Their `expected` halves are not —
they were computed by `npm run bless`, because there is no photograph to press Save on. So for
these six, "reproduces what the browser drew" means "reproduces what this machine drew"; the
checks that earn their keep are the other ones, and above all that a face in glasses draws two
lenses, that two falls of hair are drawn with a seam between them, and that no region is drawn
over the hole it wraps.
