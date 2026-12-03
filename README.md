# face-facet

Turn a face photo into geometric shapes.

Two neural networks find the face and label it; the rest is arithmetic. What you get back is
geometry — polygons, circles, ellipses with coordinates — and nothing else. The library draws
nothing and knows nothing about colour. The photograph never leaves the browser.

```bash
npm install face-facet
```

## Quick start

```js
import {traceFace, facePieces} from "face-facet";

const traced = await traceFace(image); // an <img> or a <canvas>
if (!traced.outlines) return; // no face in the picture

const {pieces} = facePieces(traced.outlines);

for (const piece of pieces) {
  ctx.beginPath();
  if (piece.points) {
    for (const [x, y] of piece.points) ctx.lineTo(x, y);
    ctx.closePath();
  } else if (piece.radius) {
    ctx.arc(piece.cx, piece.cy, piece.radius, 0, 2 * Math.PI);
  } else {
    ctx.ellipse(piece.cx, piece.cy, piece.rx, piece.ry, piece.rotate, 0, 2 * Math.PI);
  }
  // A lens is a ring of `thickness`, not a filled shape.
  if (piece.thickness) {
    ctx.lineWidth = piece.thickness;
    ctx.stroke();
  } else {
    ctx.fill();
  }
}
```

`pieces` is in paint order: the face broken into facets first, the features on top.

## Why there are two functions

This is the one thing worth understanding before anything else, because everything unusual about
the library follows from it.

**`traceFace` runs the models.** It needs a canvas and a browser, it downloads tens of megabytes
of weights, and it does not promise the same answer twice on two different machines — the
landmarker runs float16, and the segmenter's lobes appear and vanish between one machine and the
next. What it hands back is `outlines`: the regions as plain geometry, the last thing the models
touch.

**`facePieces` takes that and draws from it.** Plain arithmetic on plain numbers. Same input,
same output, on any machine, in Node, with no model and no face anywhere in sight.

Hiding both halves behind one call would make three useful things invisible:

- **Save `outlines` and replay the exact picture later.** No model, no photograph, no network.
  This library's own test suite replays fourteen stored cases in `node --test` and compares
  every coordinate.
- **Test and debug the geometry without a browser.** Everything below the line is ordinary
  arithmetic you can step through.
- **Accept a bug report that is shapes rather than somebody's face.** Three of this library's
  fixtures came from strangers reporting that their glasses came out wrong. They sent outlines.
  The fix — refitting the ellipses — was below the line, so replaying those stored outlines
  reproduced the bug exactly, and then proved it gone. None of them ever sent a photograph.

`outlines` is JSON. Roughly 90–180 KB for a portrait; the `pieces` you draw are 2–4 KB. If you
store one of them, that is the trade.

## `traceFace(image, options?)`

```js
const {width, height, faces, outlines, debug} = await traceFace(image, {inset: 0});
```

`image` is an `HTMLImageElement` with a same-origin or blob `src`, or an `HTMLCanvasElement`. A
`<video>` carrying a camera stream has no `src` and will throw; draw the frame to a canvas first.

| field             | what it is                                                 |
| ----------------- | ---------------------------------------------------------- |
| `width`, `height` | the image's own pixels                                     |
| `faces`           | one landmark array per face found, left to right, up to 5  |
| `outlines`        | the geometry, below — **`null` when no face was found**    |
| `debug`           | `{landmarks, segmentation}` — model by-products, see below |

The only option is **`inset`** (default `0`): how far to pull a traced contour inside the mask
that produced it, counted in mask pixels. It lives here rather than on `facePieces` because it
is spent while tracing — by the time there is geometry it has already been applied. `outlines`
records the value, so a replay reproduces it.

`debug` is grouped under one name because almost no caller wants it. `segmentation` is megabytes
of raw masks, and `landmarks` is only the first face's. They are kept because they are the
evidence when a region comes out wrong. Ignore the key and nothing retains them.

## `outlines` — the data contract

This is the thing worth storing.

```js
{width: 700, height: 1044, inset: 0, regions: [...]}
```

Each region has a `name` (`hair`, `nose`, `leftIris`, …) and a `type`. A real portrait:

| name        | type       | carries                                                      |
| ----------- | ---------- | ------------------------------------------------------------ |
| `nose`      | `triangle` | `points` — 3 pairs                                           |
| `mouth`     | `polygon`  | `points` — 4 pairs                                           |
| `leftIris`  | `circle`   | `cx 379.98`, `cy 292.89`, `radius 7.09`                      |
| `leftEar`   | `ellipse`  | `mask 700x1044`, `rings` — 1 part, 432 points                |
| `leftGlass` | `ellipse`  | the same, plus **`hollow: true`** — a lens, drawn as a ring  |
| `hair`      | `contour`  | `mask 700x1044`, `rings` — 23 parts, the largest 1566 points |

Two things to know:

- **Ring coordinates are in the mask's own space, not the image's.** Marching squares puts them
  on the mask grid, so they come out as whole and half numbers (`123,45.5`) rather than
  `181.3421875,67.08203125`. That is a third of the bytes and loses nothing: lifting them into
  image space is one multiplication, which the next stage does anyway. Each region carries the
  `mask` dimensions it needs for that.
- A `contour` also carries **`pulled`**, but only when `inset > 0`.

Circles, triangles and polygons come from landmarks and are already in image coordinates.

## `facePieces(outlines, options?)`

```js
const {pieces, notes, stages} = facePieces(outlines, options);
```

### `pieces`

What you draw, in paint order, features last. On the portrait above, 16 pieces: 11 polygons,
3 ellipses, 2 circles.

```js
{type: "polygon", region: "hair", feature: false, shape: 25,
 cuts: [false, false, true], points: [[259.93, 188.79], ...]}

{type: "circle",  region: "leftIris",   feature: true, cx: 379.98, cy: 292.89, radius: 7.09}

{type: "ellipse", region: "leftEar",    feature: true,
 cx: 561.52, cy: 427.97, rx: 57.31, ry: 37.05, rotate: -1.22}

{type: "ellipse", region: "leftGlass",  feature: true,
 cx: 212.64, cy: 306.08, rx: 69.19, ry: 57.89, rotate: -0.61, thickness: 12.74}
```

| field       | meaning                                                                                                                                                                                                              |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feature`   | `true` for an eye, nose, mouth, ear or lens — drawn as itself. `false` for a facet cut out of the face. The 9 non-feature polygons above are the hair, neck and clothing broken up; the other 7 pieces are features. |
| `region`    | which part of the face it belongs to                                                                                                                                                                                 |
| `shape`     | which outline this piece was cut from. Several shapes share a region, so this is the only way to tell which pieces belong together.                                                                                  |
| `cuts`      | per edge: `true` where the carving made the chord, `false` where the edge is the shape's own silhouette. Draw the two differently and the picture reads as a broken face rather than a tiling.                       |
| `thickness` | present only on a **lens**. The piece is a ring of that width, not a filled ellipse.                                                                                                                                 |

Note the two vocabularies, which are easy to confuse: `hollow` marks a glasses **region** in
`outlines`; `thickness` marks a lens **piece** here.

### Triangles and trapezoids

Four-sided pieces are exact trapezoids by construction — a piece is taken from four corners in a
row, and one is only taken when its two long sides are within 12° of parallel. They are the exception on purpose: a
picture made entirely of them reads as a tiling rather than as a face broken into facets, and
the occasional four-sided piece among the triangles is what gives it variety.

### `notes`

Diagnostics from the separation pass, `[]` when nothing went wrong. A note says which shape
could not be given the clearance it asked for, and why.

### `stages`

The geometry on the way to `pieces` — `shapes`, `lobes`, `placements`, `contours`. Useful for a
debug view or for reading a report. Nothing here is needed to draw the picture.

### Options

Every option has a default; pass only what you want to change. (`inset` is **not** here — it
belongs to `traceFace`.)

**How a region is simplified into a shape**

| option     | default |                                                                                                                                                                 |
| ---------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `floor`    | `3`     | fewest points a shape may be drawn with                                                                                                                         |
| `ceiling`  | `4`     | most points, within which the most is taken                                                                                                                     |
| `limit`    | `24`    | a shape that cannot clear its neighbours is allowed up to this many, and then only as few as it takes                                                           |
| `solidity` | `0.65`  | how close to convex a lobe must stay while a region is split into them. At `1` the lobes are strictly convex and there are many; lower leaves fewer and looser. |
| `gain`     | `0.04`  | how much more of a region a corner must cover to be worth keeping; below it the plainer shape wins                                                              |

**How shapes are kept apart**

| option      | default |                                                                                                                                                                                                                                                                                                   |
| ----------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tolerance` | `0.005` | share of its own area a region may overlap before that counts as a collision                                                                                                                                                                                                                      |
| `seam`      | `0.035` | gap between one shape and the next, as a fraction of the image's smaller side. Set a little above `slice` on purpose: a shape has to give way to reach it and seldom reaches it exactly. Asking for much more backfires — shapes overshoot, collide elsewhere, and the seam comes out _narrower_. |
| `keep`      | `0.45`  | how much of its own area a shape must hold on to while giving way. Too high and a crowded shape cannot retreat far enough to open the seam at all.                                                                                                                                                |

**How a shape is cut into pieces**

| option       | default |                                                                                                                           |
| ------------ | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| `slice`      | `0.024` | gap between the pieces one shape is cut into, same units as `seam`. The shape's own outline is left alone.                |
| `bulk`       | `0.05`  | how large a shape must be, as a fraction of the image, before it is cut across the middle rather than nibbled at the edge |
| `trapezoids` | `0.25`  | how often a piece comes off four-sided rather than as a triangle                                                          |
| `seed`       | `42`    | fixes which ones do, so the same photo gives the same picture twice                                                       |

**What gets dropped**

| option   | default  |                                                                                                                       |
| -------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `speck`  | `0.0015` | smallest a shape may be, as a fraction of the whole image                                                             |
| `sliver` | `0.001`  | the same for a single piece once a shape has been cut up, so a needle can be dropped without taking its shape with it |

Measured on one portrait, so you can see the scale of each:

```
trapezoids 0      7 triangles + 1 four-sided
trapezoids 0.25   8 triangles + 1 four-sided     (the default)
trapezoids 1      6 triangles + 3 four-sided

seed 42           first polygon at [260,189]
seed 7            first polygon at [391,130]

limit 4 / 24 / 60   16 pieces either way
```

That last one is worth noticing: `limit` is a ceiling that a shape reaches only when it cannot
otherwise clear its neighbours, not a target. On an uncrowded face it changes nothing.

## `warmUp()`

```js
await warmUp(); // on the first user gesture, not on page load
```

Fetches both models without asking them to look at anything. This exists because there is no way
to warm them up through `traceFace`: handing it a blank canvas finds no face, so it returns
before reaching the segmenter — which is the model worth warming, being the larger download and
seconds to run against the landmarker's twenty-five milliseconds.

## More than one face

Up to five. The regions and pieces of the second face are suffixed `#2`, the third `#3`, and so
on: `leftIris`, `nose`, `mouth` for the first, then `leftIris#2`, `nose#2`, `mouth#2`.
`faces.length` tells you how many were found. `debug.landmarks` is the first face's only.

## Privacy

The camera frame is drawn, measured and discarded in the browser. No photograph is produced,
stored, uploaded or returned, in any form, at any size. `outlines` and `pieces` are coordinates;
`debug.landmarks` is coordinates too. Nothing in this library sends anything anywhere except the
two model downloads.

## Models and browser support

Needs a browser with a canvas. Two models are fetched on first use:

- **MediaPipe Face Landmarker** (float16) from Google's model storage, with its WASM runtime
  from jsDelivr.
- **`Xenova/face-parsing`** through transformers.js, pinned to `fp32`. WebGPU is used when
  available and WASM otherwise — but the precision is pinned either way, because choosing fp32
  on a GPU and fp16 on a CPU would make the picture follow the machine.

Together they are tens of megabytes on first load, then cached by the browser.

## Development

```bash
npm test        # replays the stored fixtures — no browser, no models, no network
npm run dev     # the dev page: every stage drawn as its own panel, with a Save button
npm run report  # the numbers for every fixture at once
```

The fixtures are the interesting part of the test suite: each one is the outlines a real browser
traced from a photograph, plus everything the arithmetic made of them. See
[`test/fixtures/README.md`](test/fixtures/README.md).

Rendering is deliberately not part of the library. For a worked example — watercolour washes,
palettes, sprite baking — see [`app/`](app/) and [`shared/watercolor.js`](shared/watercolor.js).

## License

MIT
