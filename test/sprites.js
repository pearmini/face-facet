// Does a composite of baked sprites equal the picture renderWatercolor draws?
//
// The app cannot animate the washes as live SVG — the filters are too costly to re-run every
// frame, and `feTurbulence` lives in user space, so a moving element swims through the noise. So
// each piece is painted once at its final position and the bitmap is flown instead. That trade
// is only worth anything if the landed composite IS the picture, pixel for pixel, rather than
// something that merely resembles it. This measures that, on every fixture.
//
// Runs on the outlines, so no models, no photographs, no network: `faceShapes` is arithmetic.
//
//   node script/sprite-check.js

import {faceShapes} from "../src/shapes.js";
import {renderWatercolor} from "./render.js";
import {bakeSprites, closeSprites} from "../app/src/watercolorSprites.js";
import {PAPER, domainOf, makePalette} from "../shared/watercolor.js";

const SCALE = 1;

function rasterize(svg, width, height, scale) {
  const text = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([text], {type: "image/svg+xml;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  return image.decode().then(() => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    return canvas;
  });
}

// The same compositing revealAnimation does, with every piece landed: no rotation, full alpha.
function composite(sprites, width, height, scale) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.fillStyle = PAPER;
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = "multiply";
  for (const sprite of sprites) {
    context.drawImage(sprite.bitmap, sprite.rect.x, sprite.rect.y, sprite.rect.w, sprite.rect.h);
  }
  return canvas;
}

// How far apart the two pictures are, and — the part that actually decides it — whether the
// pixels that differ have any THICKNESS.
//
// Counting differing pixels is a poor test here. The wash ends in an alpha curve of `19 -9`,
// near enough vertical that wherever the two compositing paths disagree by a hair the pixel does
// not shade differently, it flips outright; every isolated disagreement reads as a swing of
// 200-odd. Worse, those flips are not scattered. Where a wash edge happens to run nearly along
// the pixel grid, a whole row sits at the same point on that curve and goes together, so the
// difference comes out as a hairline a couple of hundred pixels long. Counting neighbours cannot
// tell that from a fault; it is clustered either way.
//
// What separates them is dimension. A hairline is one pixel wide, so a pixel on it has
// neighbours along the line and nothing above or below. A piece in the wrong place, missing, or
// recoloured is an AREA, and every pixel inside it is surrounded. So `solid` counts only pixels
// whose four orthogonal neighbours all differ too: hairlines score zero however long they run,
// and `sliver` — the smallest piece the library will keep, a thousandth of the picture — would
// score hundreds.
function compare(a, b) {
  const pa = a.getContext("2d").getImageData(0, 0, a.width, a.height).data;
  const pb = b.getContext("2d").getImageData(0, 0, b.width, b.height).data;
  const {width, height} = a;
  const pixels = width * height;
  const off = new Uint8Array(pixels);
  let worst = 0;
  let sum = 0;
  let over2 = 0;
  let over8 = 0;
  for (let p = 0; p < pixels; p++) {
    const i = p * 4;
    const d = Math.max(
      Math.abs(pa[i] - pb[i]),
      Math.abs(pa[i + 1] - pb[i + 1]),
      Math.abs(pa[i + 2] - pb[i + 2]),
      Math.abs(pa[i + 3] - pb[i + 3]),
    );
    sum += d;
    if (d > worst) worst = d;
    if (d > 2) over2++;
    if (d > 8) {
      over8++;
      off[p] = 1;
    }
  }

  let solid = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (off[p] && off[p - 1] && off[p + 1] && off[p - width] && off[p + width]) solid++;
    }
  }

  return {worst, mean: sum / pixels, over2: over2 / pixels, over8: over8 / pixels, solid, pixels};
}

function differenceMap(a, b) {
  const pa = a.getContext("2d").getImageData(0, 0, a.width, a.height);
  const pb = b.getContext("2d").getImageData(0, 0, b.width, b.height).data;
  const canvas = document.createElement("canvas");
  canvas.width = a.width;
  canvas.height = a.height;
  const image = canvas.getContext("2d").createImageData(a.width, a.height);
  for (let i = 0; i < pa.data.length; i += 4) {
    const d = Math.max(
      Math.abs(pa.data[i] - pb[i]),
      Math.abs(pa.data[i + 1] - pb[i + 1]),
      Math.abs(pa.data[i + 2] - pb[i + 2]),
      Math.abs(pa.data[i + 3] - pb[i + 3]),
    );
    const ink = d > 2 ? 0 : 255;
    image.data[i] = ink;
    image.data[i + 1] = ink;
    image.data[i + 2] = ink;
    image.data[i + 3] = 255;
  }
  canvas.getContext("2d").putImageData(image, 0, 0);
  return canvas;
}

const out = document.getElementById("out");
const lines = [];
const say = (text) => {
  lines.push(text);
  out.textContent = lines.join("\n");
};

const names = await fetch("/fixtures/index.json")
  .then((r) => (r.ok ? r.json() : null))
  .catch(() => null)
  .then(
    (list) =>
      list ?? [
        "portraitBeanie",
        "portraitBeard",
        "portraitCurls",
        "portraitFleece",
        "portraitGlasses",
        "portraitLongHair",
        "portraitMan",
        "portraitProfile",
        "portraitVeil",
        "portraitWoolhat",
      ],
  );

// ?only=<case> narrows the run to one fixture, for looking closely at a bad number.
const only = new URL(location).searchParams.get("only");
const chosen = only ? names.filter((n) => n === only) : names;

const results = [];
for (const name of chosen) {
  const outline = await fetch(`/fixtures/${name}.outline.json`).then((r) => r.json());
  const options = outline.options ?? {};
  const {triangles} = faceShapes(outline, options);
  const {width, height} = outline;

  // One palette, one domain, both sides — otherwise this measures colour assignment rather than
  // the thing it is meant to measure.
  const domain = domainOf(triangles);
  const live = await rasterize(
    renderWatercolor(triangles, {width, height, pad: 0, scheme: makePalette(domain)}),
    width,
    height,
    SCALE,
  );
  const sprites = await bakeSprites(triangles, {scale: SCALE, palette: makePalette(domain)});
  const baked = composite(sprites, width, height, SCALE);

  const stats = compare(live, baked);
  results.push({name, ...stats, pieces: triangles.length});
  say(
    `${name.padEnd(18)} ${String(triangles.length).padStart(3)} shapes   ` +
      `worst ${String(stats.worst).padStart(3)}   mean ${stats.mean.toFixed(3)}   ` +
      `>8 ${(stats.over8 * 100).toFixed(3)}%   solid ${stats.solid}`,
  );

  // Both pictures and the difference between them, so a bad number can be looked at rather than
  // guessed about. The difference is amplified hard and inverted: a scattered fringe along the
  // wet edges is the antialiasing these two compositing paths cannot agree on, and is fine; a
  // solid patch is a piece in the wrong place, which is not.
  const diff = differenceMap(live, baked);
  diff.dataset.diff = name;
  for (const canvas of [live, baked, diff]) {
    canvas.style.width = "300px";
    canvas.style.height = "auto";
    document.body.append(canvas);
  }
  closeSprites(sprites);
}

window.__spriteCheck = results;
say("");
say("done");
