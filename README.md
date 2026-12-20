# Face Facet

**Turn a portrait into shapes, reveal hidden simplicity!**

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

[**Try it live →**](https://facet.bairui.dev/) · [**See the gallery →**](https://facet.bairui.dev/gallery) · [**How it works →**](https://facet.bairui.dev/about)

## How it works

![The six steps, each shown as one picture of the same photograph](./img/steps.jpg)

Two models run in the browser, on the whole image at once:

- **MediaPipe Face Landmarker** (float16) finds up to five faces and returns their landmark
  points. The faces are sorted left to right, so the same photograph names the same person
  "face 2" on every machine. The irises, nose and mouth are drawn straight from these points.
- **`Xenova/face-parsing`** (transformers.js) labels every pixel — `hair`, `neck`, `cloth`,
  `hat`, `l_ear`, `r_ear`, `eye_g` — giving one mask per part. WebGPU is used when available and
  WASM otherwise, but the precision is pinned to `fp32` either way: picking the quantised
  weights on one machine and not another is picking a different model, and a different model
  draws a different face.

Then, in `traceFace`:

1. **Regions.** The masks and the landmarks are combined into one list. A pair of glasses
   arrives under a single label with the bridge joining the lenses, so its mask is cut at the
   nose bridge — otherwise a shape fitted to it is one ellipse lying across the whole face.
2. **Trace.** Marching squares turns each mask into rings, left in the mask's own coordinates.
   **This is where the raster ends**, and what comes out is `outlines`.

Everything after that is `facePieces`, and it is ordinary arithmetic — no masks, no photograph,
no network:

3. **Simplify.** Each ring is reduced to as few points as it can be drawn with, and ellipses are
   fitted to the ears and lenses from their rings.
4. **Place and separate.** Features go down first, since they are the smallest and carry the
   likeness; the rest are placed smallest first and then give way to each other until there is a
   seam between them. Anything too small to be worth drawing is dropped.
5. **Carve.** Each remaining shape is cut into triangles and trapezoids, with a gap sliced
   between them, and that is `pieces`.

## Install

```bash
npm install face-facet
```

Or from a CDN, as one self-contained file exposing `f2`:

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

One, because it is the only one a caller has a reason to turn:

| option | default | what it does                                                                                |
| ------ | ------- | ------------------------------------------------------------------------------------------- |
| `seed` | `42`    | fixes which pieces come off four-sided, so the same photograph gives the same picture twice |

```
seed 42   first polygon at [260,189]
seed 7    first polygon at [391,130]
```

Everything else about how a face is cut up — how near to convex a lobe must stay, how wide the
seam is, how small a piece may be before it is dropped — is fixed inside the library. Those were
options once and nobody ever set one, so they read as decisions a caller had to make about a
face they had not seen. Anything other than `seed` is ignored rather than refused, so a portrait
saved by an older version still replays.

`inset` is **not** here either — it belongs to `traceFace`.

### `warmUp()`

```js
await warmUp(); // on the first user gesture, not on page load
```

Fetches both models without asking them to look at anything. It exists because there is no way to
warm them up through `traceFace`: a blank canvas finds no face, so it returns before reaching the
segmenter — which is the model worth warming.

### `face-facet/draw`

The library itself draws nothing, and that does not change. But the washes in the pictures above
are the part nobody can rediscover from `pieces` alone, so the look ships beside it, opt-in:

```js
import {facePieces} from "face-facet";
import {watercolor} from "face-facet/draw";

const {pieces} = facePieces(outlines);
document.body.append(watercolor(pieces, {width: outlines.width, height: outlines.height}));
```

#### `watercolor(pieces, options)`

Returns a detached `<svg>` element — append it, or serialize it with `XMLSerializer` and save it.
It reads nothing from the document but `createElementNS`, so pass a `document` option and it runs
under jsdom too.

| option                           | default                                                               |                                                                          |
| -------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `width`, `height`                | required                                                              | the frame the pieces were measured in                                    |
| `pad`                            | `24`                                                                  | room around it, or a wash is cut off square at the edge                  |
| `background`                     | `"#fbf8f1"`                                                           | paper. `null` for none, but washes multiply and need a ground            |
| `colors`                         | [Observable 10](https://observablehq.com/@observablehq/observable-10) | any list of any length, handed out by feature                            |
| `domain`                         | derived                                                               | the colour order: a list of feature names, or the shapes to read it from |
| `wobble`, `grain`, `strokeWidth` | `18`, `0.08`, `3.5`                                                   | how far the paint wanders, the paper's tooth, the line                   |

#### `linework(shapes, options)`

The same shapes drawn as line work instead of washes — mostly for showing the working. Every
step of the pipeline above is a shape array in the same format, so one function draws any of
them, or the finished `pieces`, or `outlines`, whose rings are in the mask's own coordinates and
are lifted here.

```js
import {linework} from "face-facet/draw";

const {pieces, stages} = facePieces(outlines);

for (const step of [outlines, stages.contours, stages.lobes, stages.placements, stages.shapes, pieces]) {
  // `domain: pieces` so all six panels colour the same feature the same way
  document.body.append(linework(step, {width: outlines.width, height: outlines.height, domain: pieces, size: 230}));
}
```

Also returns a detached `<svg>`. `width` and `height` are required, except on `outlines`, which
carries its own.

| option   | default           |                                                                      |
| -------- | ----------------- | -------------------------------------------------------------------- |
| `fill`   | `false`           | hollow by default: these are read by where shapes do and do not meet |
| `ink`    | —                 | one colour for everything, instead of one per feature                |
| `stroke` | `3`               | line width. A lens ignores it and uses its own `thickness`           |
| `size`   | the frame's width | rendered width in px, with the height following                      |
| `pad`    | `0`               | room around the frame                                                |
| `colors` | Dark2             | ink on white, where Observable 10 reads as washed out                |
| `domain` | derived           | as above — pass the same shapes to every panel and they all agree    |

## Export as SVG

What `watercolor` and `linework` return is a detached `<svg>` element that stands on its own —
it carries its `xmlns`, and its filters are named so that two of them on one page cannot collide.
So a file is one line:

```js
const markup = new XMLSerializer().serializeToString(watercolor(pieces, {width, height}));
```

In a browser, that string is a download:

```js
const href = URL.createObjectURL(new Blob([markup], {type: "image/svg+xml"}));
const a = Object.assign(document.createElement("a"), {href, download: "face-facet.svg"});
document.body.append(a);
a.click();
a.remove();
setTimeout(() => URL.revokeObjectURL(href), 1000);
```

In the document, and revoked a beat later, for two browsers rather than for tidiness: Firefox
does not follow a click on a detached anchor, and Safari can cancel a download whose URL is
revoked in the same task that started it.

In Node there is no `document` to take one from, so hand `watercolor` one:

```js
import {JSDOM} from "jsdom";

const {window} = new JSDOM();
const svg = watercolor(pieces, {width, height, document: window.document});
writeFileSync("face-facet.svg", svg.outerHTML);
```

`outerHTML` rather than `XMLSerializer` there: jsdom repeats the `xmlns` the element already
carries, and a duplicate attribute is not well-formed XML, so the file comes out unreadable. In a
browser either serializer gives the same bytes.

Each wash is its own SVG filter, so expect 11–25 kB for a portrait, depending on how many pieces
it has. `linework` draws the same face in 2–5 kB.

## Privacy

The camera frame is drawn, measured and discarded in the browser. No photograph is produced,
stored or sent, in any form, at any size. What a saved portrait holds is `outlines`, the pieces
derived from them, and a small picture of the drawing those pieces make — enough to draw the
picture again, not enough to recover the face.

That last part is newer than the rest, so it is worth being exact about. Adding a portrait to
the gallery uploads a 480-pixel image of **the drawing** — the same flat shapes the grid was
painting anyway, from the same renderer — so that the gallery can show ninety cards without
rebuilding ninety watercolours in your browser. It is not a photograph, it is not derived from
one beyond the geometry already stored, and nothing of the camera frame survives in it.

The only photograph the app ever shows you is the pair at the top of this page and on
`/about`, which is a [Pexels](https://www.pexels.com/photo/two-women-smiling-3225723/)
photograph, not anybody's capture. The test fixtures in
[`test/images/`](./test/images/SOURCES.md) are stock photographs too, each credited there, and
none of them is of anybody connected to this project.

One exception, and it is opt-in twice over. The app has a show mode, `?show=true`, meant for a
machine standing unattended in a room full of people. There the two download buttons are replaced
by **Scan to save**, because a file saved from a kiosk lands on the host's laptop rather than in
the hands of the person who made it. Pressing that button — and only pressing it — uploads the
**rendered portrait**, the drawing, to [litterbox](https://litterbox.catbox.moe/), which holds it
for 24 hours and then deletes it. No photograph is involved at any point, and the camera frame is
discarded exactly as it is everywhere else. But the drawing does leave the browser, and the link
it comes back as is unlisted rather than private: anybody holding it can open the image until it
expires.

Litterbox goes down — on 19 December 2026 it answered 500 to every portrait-sized file for hours
— so when it will not take the picture the app falls back to [catbox](https://catbox.moe/), the
same operator's permanent host, and then to a public bucket in this project's own Supabase. The
same drawing and the same unlisted link each time, but **neither fallback expires**: a picture
that lands on one of those stays until it is deleted. That is the trade, and it is the right way
round, because the alternative is a visitor who scanned a code and got nothing. The bucket is
emptied after a show — one line, at the bottom of `app/supabase/storage.sql`.

## Credits

- Thanks to 细软 美学研究 on RedNote for the idea itself:
  [「审美积累」轻松上手块面人像插画](https://www.xiaohongshu.com/explore/6adb65bd000000002c021e1b?xsec_token=ABTUd-i4wd3aAJc1W9stq13UoifAQ3R5Qg4teyz3j74NY=&xsec_source=pc_user)
  cuts a face into flat geometric blocks by hand. This does the same by program, in a few styles.
- Thanks to Toph Tucker ([@tophtucker](https://github.com/tophtucker)) for inspiring live mode
  with [face faceting live](https://observablehq.com/@tophtucker/face-faceting-live)!

## License

MIT © 2026 Bairui Su

<p align="center">
  <a href="https://facet.bairui.dev/"><strong>facet.bairui.dev</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/pearmini/face-facet">Source</a>
</p>
