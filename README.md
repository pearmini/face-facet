# Face Facet

**A photograph in. A couple of dozen flat shapes out.**

[![Live demo](https://img.shields.io/badge/demo-facet.bairui.dev-141414?style=for-the-badge)](https://facet.bairui.dev/)
[![How it works](https://img.shields.io/badge/how%20it%20works-six%20pictures-f6f6f6?style=for-the-badge&color=141414)](https://facet.bairui.dev/about)
[![License](https://img.shields.io/badge/license-MIT-141414?style=for-the-badge)](#license)

![A photograph of two people beside the same photograph as flat coloured shapes](./img/hero.jpg)

Face Facet is a JavaScript library that turns a face photo into geometric shapes — triangles,
trapezoids, circles and ellipses, laid out so the face is still in there. It returns geometry
and draws nothing, so the picture above is one renderer's opinion and yours can be different.

No language model anywhere in it. Two small vision models find the face and label its parts, and
everything after that is arithmetic.

**You are welcome here.** Open the [live app](https://facet.bairui.dev/), point your camera, and
watch your portrait come apart into shapes. When you like it, press **Save** — it joins the
[gallery](https://facet.bairui.dev/gallery) beside the examples. No photograph is kept, by you
or by anyone: the frame is measured in your browser and thrown away, and what is stored is the
outlines it left behind.

![Eleven example portraits, each one a face made of flat shapes](./img/examples.jpg)

> _The face is never drawn. It is what is left between the shapes._

[**Try it live →**](https://facet.bairui.dev/) · [**See the gallery →**](https://facet.bairui.dev/gallery) · [**How it works →**](https://facet.bairui.dev/about)

## What it does

1. **Capture** — Point your webcam at the screen, or hand the library an image.
2. **Segment** — `Xenova/face-parsing` labels every pixel; MediaPipe returns landmark points.
3. **Trace** — Marching squares turns each mask into rings. **The raster ends here.**
4. **Simplify** — Each ring is reduced to as few points as it can be drawn with.
5. **Separate** — Shapes give way to each other until a seam opens between them.
6. **Carve** — Each shape is cut into triangles and trapezoids, and those are the pieces.

![The six steps, each shown as one picture of the same photograph](./img/steps.jpg)

Up to **five faces** can be in frame at once. They are sorted left to right, so the same
photograph names the same person `#2` on every machine.

## Why it exists

Abstraction is a way of asking what is essential. Strip a face down to two dozen flat shapes and
most of it is gone — and the face is still there, in the gaps, in the angle of a shoulder, in
where the hair falls. The question the project keeps asking is how little is enough.

It is a library rather than an app because the interesting part is the geometry, and a geometry
library can be drawn in watercolour, in ink, in thread, or cut out of paper. The app at
[facet.bairui.dev](https://facet.bairui.dev/) is one renderer and lives in [`app/`](./app).

## How it works

```
Image / canvas
      │
      ▼
┌──────────────────────────────────────────┐
│  MediaPipe Face Landmarker (float16)     │  irises, nose, mouth, face oval
│  Xenova/face-parsing (transformers.js)   │  hair, neck, cloth, ears, glasses
├──────────────────────────────────────────┤
│  Regions · glasses cut at the bridge     │
│  Trace · marching squares → rings        │
└──────────────────────────────────────────┘
      │
      ▼   outlines — plain JSON, 90–180 KB.  THE RASTER ENDS HERE
      │
╌ ╌ ╌ ╌ ╌ ╌ ╌ ╌ ╌ the determinism line ╌ ╌ ╌ ╌ ╌ ╌ ╌ ╌ ╌ ╌ ╌ ╌ ╌
      │                 no models · no masks · no photograph
      ▼
┌──────────────────────────────────────────┐
│  Simplify · fit ellipses to ears, lenses │
│  Place and separate · open the seams     │
│  Carve · triangles and trapezoids        │
└──────────────────────────────────────────┘
      │
      ▼
   pieces — 2–4 KB, in paint order, features last
```

**Above the line**, `traceFace` runs two neural networks. It needs a DOM and a canvas, it picks
WebGPU or WASM depending on the machine, and it does not promise the same answer twice on two
different ones. (The precision is pinned to `fp32` either way: choosing quantised weights on one
machine and not another is choosing a different model, and a different model draws a different
face.)

**Below the line**, `facePieces` is plain arithmetic on plain numbers. Same input, same output,
on any machine, forever. Three things follow from that, and they are why the split is in the API
rather than hidden inside one call:

- **Store `outlines`, replay the picture.** No model, no network, no photograph. The gallery is
  rebaked from stored outlines whenever the geometry changes.
- **Test the geometry in Node.** `npm test` replays fixtures with no browser and no face in the
  room, and the suite checks the result is identical to the browser's, bit for bit.
- **Fix a bug you cannot reproduce.** Three real glasses bugs arrived as outlines from people
  whose photographs no longer existed, and were fixed by replaying them. That is why ellipse
  fitting lives _below_ the line: above it, those reports would have been unfixable.

## Install

Not on npm yet. Clone it and import from `src/`, or point a dependency at the repository:

```bash
git clone https://github.com/pearmini/face-facet.git
cd face-facet
npm install
```

Once it is published:

```bash
npm install face-facet
```

```html
<script src="https://cdn.jsdelivr.net/npm/face-facet"></script>
<script>
  const traced = await f2.traceFace(image);
</script>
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

## API reference

### `traceFace(image, options?)`

```js
const {width, height, faces, outlines, debug} = await traceFace(image, {inset: 0});
```

`image` is an `HTMLImageElement` with a same-origin or blob `src`, or an `HTMLCanvasElement`. A
`<video>` carrying a camera stream has no `src` and will throw; draw the frame to a canvas first.

| field             | what it is                                                        |
| ----------------- | ----------------------------------------------------------------- |
| `width`, `height` | the image's own pixels                                            |
| `faces`           | one landmark array per face found, left to right, up to 5         |
| `outlines`        | the geometry, below — **`null` when no face was found**           |
| `debug`           | `{landmarks, segmentation}` — raw masks and the first face's only |

**`inset`** (default `0`) is the only option: how far to pull a traced contour inside the mask
that produced it, in mask pixels. It belongs here rather than on `facePieces` because it is spent
while tracing. `outlines` records it, so a replay reproduces it.

### `outlines`

The thing worth storing — plain JSON, around 90–180 KB for a portrait.

```js
{width: 700, height: 1044, inset: 0, regions: [...]}
```

Each region has a `name` (`hair`, `nose`, `leftIris`, …) and a `type`. From a real portrait:

| name        | type       | carries                                                     |
| ----------- | ---------- | ----------------------------------------------------------- |
| `nose`      | `triangle` | `points` — 3 pairs                                          |
| `mouth`     | `polygon`  | `points` — 4 pairs                                          |
| `leftIris`  | `circle`   | `cx 379.98`, `cy 292.89`, `radius 7.09`                     |
| `leftEar`   | `ellipse`  | `mask 700x1044`, `rings` — 1 part, 432 points               |
| `leftGlass` | `ellipse`  | the same, plus **`hollow: true`** — a lens, drawn as a ring |
| `hair`      | `contour`  | `mask 700x1044`, `rings` — 23 parts, largest 1566 points    |

**Ring coordinates are in the mask's own space, not the image's** — whole and half numbers
(`123,45.5`), a third of the bytes, one multiplication to lift. Each region carries the `mask`
dimensions needed for that. Circles, triangles and polygons come from landmarks and are already
in image coordinates. A `contour` also carries `pulled`, but only when `inset > 0`.

With more than one face in frame, the second face's regions are suffixed `#2`, the third `#3`:
`leftIris`, `nose`, `mouth`, then `leftIris#2`, `nose#2`, `mouth#2`.

### `facePieces(outlines, options?)`

```js
const {pieces, notes, stages} = facePieces(outlines, options);
```

| field    | what it is                                                                          |
| -------- | ----------------------------------------------------------------------------------- |
| `pieces` | what you draw, in paint order, features last. Around 2–4 KB.                        |
| `notes`  | diagnostics from the separation pass, `[]` when nothing went wrong                  |
| `stages` | `{shapes, lobes, placements, contours}` — the geometry on the way, for a debug view |

#### A piece

On one portrait, 16 pieces: 11 polygons, 3 ellipses, 2 circles.

```js
{type: "polygon", region: "hair", feature: false, shape: 25,
 cuts: [false, false, true], points: [[259.93, 188.79], ...]}

{type: "circle",  region: "leftIris",  feature: true, cx: 379.98, cy: 292.89, radius: 7.09}

{type: "ellipse", region: "leftEar",   feature: true,
 cx: 561.52, cy: 427.97, rx: 57.31, ry: 37.05, rotate: -1.22}

{type: "ellipse", region: "leftGlass", feature: true,
 cx: 212.64, cy: 306.08, rx: 69.19, ry: 57.89, rotate: -0.61, thickness: 12.74}
```

| field       | meaning                                                                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feature`   | `true` for an eye, nose, mouth, ear or lens — drawn as itself. `false` for a facet cut out of the face. On the portrait above, 9 non-feature polygons are hair, neck and clothing broken up; 7 pieces are features. |
| `region`    | which part of the face it belongs to                                                                                                                                                                                |
| `shape`     | which outline the piece was cut from. Several shapes share a region, so this is the only way to tell which pieces belong together.                                                                                  |
| `cuts`      | per edge: `true` where the carving made the chord, `false` where the edge is the shape's own silhouette. Draw them differently and the picture reads as a broken face rather than a tiling.                         |
| `thickness` | present only on a **lens** — the piece is a ring of that width, not a filled ellipse                                                                                                                                |

Two words at two levels, easy to confuse: `hollow` marks a glasses **region** in `outlines`;
`thickness` marks a lens **piece** here.

Four-sided pieces are exact trapezoids by construction — one is taken only when its two long
sides are within 12° of parallel. They are the exception on purpose: a picture made entirely of
them reads as a tiling rather than as a face broken into facets.

#### Options

Every option has a default; pass only what you want to change. `inset` is **not** here — it
belongs to `traceFace`.

| option     | default | how a region is simplified into a shape                                                                            |
| ---------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| `floor`    | `3`     | fewest points a shape may be drawn with                                                                            |
| `ceiling`  | `4`     | most points, within which the most is taken                                                                        |
| `limit`    | `24`    | a shape that cannot clear its neighbours is allowed up to this many, then only as few as it takes                  |
| `solidity` | `0.65`  | how close to convex a lobe must stay while a region is split. At `1` lobes are strictly convex and there are many. |
| `gain`     | `0.04`  | how much more of a region a corner must cover to be worth keeping                                                  |

| option      | default | how shapes are kept apart                                                                                                                                                    |
| ----------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tolerance` | `0.005` | share of its own area a region may overlap before that counts as a collision                                                                                                 |
| `seam`      | `0.035` | gap between one shape and the next, as a fraction of the image's smaller side. Ask for much more and shapes overshoot, collide elsewhere, and the seam comes out _narrower_. |
| `keep`      | `0.45`  | how much of its own area a shape must hold on to while giving way                                                                                                            |

| option       | default | how a shape is cut into pieces                                                                     |
| ------------ | ------- | -------------------------------------------------------------------------------------------------- |
| `slice`      | `0.024` | gap between the pieces one shape is cut into, same units as `seam`. Its own outline is left alone. |
| `bulk`       | `0.05`  | how large a shape must be before it is cut across the middle rather than nibbled at the edge       |
| `trapezoids` | `0.25`  | how often a piece comes off four-sided rather than as a triangle                                   |
| `seed`       | `42`    | fixes which ones do, so the same photo gives the same picture twice                                |

| option   | default | what gets dropped                                                                |
| -------- | ------- | -------------------------------------------------------------------------------- |
| `speck`  | `0.002` | smallest a shape may be, as a fraction of the whole image                        |
| `sliver` | `0.001` | the same for a single piece, so a needle can be dropped without taking its shape |

Measured on one portrait, so the scale of each is visible:

```
trapezoids 0      7 triangles + 1 four-sided
trapezoids 0.25   8 triangles + 1 four-sided     (the default)
trapezoids 1      6 triangles + 3 four-sided

seed 42           first polygon at [260,189]
seed 7            first polygon at [391,130]

limit 4 / 24 / 60   16 pieces either way
```

That last row is the useful one: `limit` is a ceiling a shape reaches only when it cannot
otherwise clear its neighbours, not a target. On an uncrowded face it changes nothing.

### `warmUp()`

```js
await warmUp(); // on the first user gesture, not on page load
```

Fetches both models without asking them to look at anything. It exists because there is no way to
warm them up through `traceFace`: a blank canvas finds no face, so it returns before reaching the
segmenter — which is the model worth warming.

## Tech stack

| Layer   | Tools                                                                                                                                                                                                                                                                                                                                   |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library | Plain ESM, no framework. [`d3-contour`](https://d3js.org/d3-contour) marching squares, [`polygon-clipping`](https://github.com/mfogel/polygon-clipping), [`earcut`](https://github.com/mapbox/earcut), [`d3-random`](https://d3js.org/d3-random) seeded                                                                                 |
| Vision  | [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) Face Landmarker (float16) · [`Xenova/face-parsing`](https://huggingface.co/Xenova/face-parsing) through [transformers.js](https://huggingface.co/docs/transformers.js), WebGPU where there is one and WASM otherwise, `fp32` either way |
| App     | React 19, React Router 7, Vite 6, [Rough.js](https://roughjs.com/) for the watercolour wash                                                                                                                                                                                                                                             |
| Gallery | [Supabase](https://supabase.com/) — Postgres, anon key in the browser, Row Level Security; a `facefacet_browser_id` in `localStorage` so you can delete only your own                                                                                                                                                                   |
| Build   | Rollup for the UMD bundle, Vercel for the app                                                                                                                                                                                                                                                                                           |

Both models run **in the browser**. No server-side vision, no API key, no upload.

## Getting started

**Requirements:** Node.js 18+

```bash
npm install
npm run dev        # the library's own dev page
npm run dev:app    # the camera app
```

Both default to port 5173, so run one at a time or let Vite pick the next port. The dev page
draws every stage of a case side by side and has a **Save** button that writes a fixture. The
models are fetched from a CDN on first use and are tens of megabytes, so the first run takes a
moment.

```bash
npm test           # replays the fixtures in Node, no browser
npm run lint
npm run build:app  # production build of the app
npm run report     # measure one case and print the numbers
npm run steps      # rebake the pictures on the /about page
npm run rebake     # re-derive stored gallery portraits from their outlines
```

### Supabase (the gallery)

Saving needs a Supabase project; without one the app still runs and the Save button is simply
the only thing that does not work.

1. Run [`app/supabase/facets.sql`](./app/supabase/facets.sql) and
   [`reports.sql`](./app/supabase/reports.sql) in the SQL editor.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `app/.env.local`, and on Vercel.

The service-role key is never one of those two. It is read without the `VITE_` prefix, in
`vite.config.js` at build time only, so it cannot reach a bundle.

## Project structure

```
face-facet/
├── src/                    # the library — geometry only, draws nothing
│   ├── index.js            # traceFace · facePieces · warmUp
│   ├── traceFace.js        # above the line: the two models, composed
│   ├── regions.js          # masks + landmarks → one list of regions
│   ├── trace.js            # marching squares → rings. the raster ends here
│   ├── shapes.js           # below the line: the whole arithmetic half
│   ├── simplify.js         # rings → as few points as will do
│   ├── separate.js         # push shapes apart until a seam opens
│   └── carve.js            # shapes → triangles and trapezoids
├── app/                    # the camera app at facet.bairui.dev
│   ├── src/App.jsx         # capture → traceFace → facePieces → paint
│   ├── src/AboutPage.jsx   # the six pictures, baked at build time
│   ├── src/lib/            # Supabase client, gallery API, record shape
│   └── supabase/           # facets.sql, reports.sql — schema and RLS
├── shared/                 # the watercolour renderer, used by app and dev page
├── test/                   # fixtures, replayed in Node
└── script/                 # bless, rebake, report, make-steps
```

## Routes

| Path         | What is there                                       |
| ------------ | --------------------------------------------------- |
| `/`          | Point the camera, take a frame, watch it come apart |
| `/gallery`   | **Examples**, then **From the community**           |
| `/about`     | The six pictures, one photograph, no prose          |
| `/facet/:id` | One saved portrait, with a link to share            |

## Privacy

The camera frame is drawn, measured and discarded in the browser. No photograph is produced,
stored or sent, in any form, at any size. What a saved portrait holds is `outlines` and the
pieces derived from them — enough to draw the picture again, not enough to recover the face.

The one photograph this project publishes is the pair at the top of this page and on `/about`,
which is a [Pexels](https://www.pexels.com/photo/two-women-smiling-3225723/) photograph, not
anybody's capture.

## Credits

**Created by [Bairui Su](https://bairui.dev/)** — ITP, NYU

- A sibling of [BioGlyph](https://bio.bairui.dev/), which asks the same question with one line
  instead of two dozen shapes
- Masks from [`Xenova/face-parsing`](https://huggingface.co/Xenova/face-parsing); landmarks from
  [MediaPipe](https://ai.google.dev/edge/mediapipe)
- Example photographs from [Pexels](https://www.pexels.com/), credited in
  [`test/images/SOURCES.md`](./test/images/SOURCES.md)

## License

MIT © 2026 Bairui Su

<p align="center">
  <a href="https://facet.bairui.dev/"><strong>facet.bairui.dev</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/pearmini/face-facet">Source</a>
  &nbsp;·&nbsp;
  <a href="https://bairui.dev/">Blog</a>
</p>

<p align="center"><em>The face is never drawn.</em></p>
