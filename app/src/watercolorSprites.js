import {
  FILTER_REGION,
  WASH,
  colorOf,
  isDrawable,
  paperFilterMarkup,
  reachOf,
  shapeNode,
  washFilterMarkup,
} from "../../shared/watercolor.js";

// Each piece, painted once and turned into a bitmap that can be flown around.
//
// The naive way to animate the washes is to put them on screen as SVG and transform them. That
// fails twice. Each shape carries two filters — a paper grain and a five-stage wash with
// four-octave turbulence — and moving a filtered element re-runs the whole stack every frame.
// Worse, and this is the part that cannot be tuned away: `feTurbulence` is evaluated in USER
// SPACE. Move the element and it samples a different part of the noise field, so the paint
// crawls over the shape while it travels. It looks like a bug because it is one.
//
// So each piece is painted at the position it is going to end up at, rasterized there, and only
// then moved. The noise is fixed at the moment of baking, which means the texture is still while
// the piece flies and — the point of the whole exercise — the picture once everything has landed
// is the picture `renderWatercolor` draws. Nothing is approximated; it is the same filters on the
// same geometry from the same module.
//
// Two consequences worth stating, because they are easy to undo by accident:
//
//   * The shape keeps its ORIGINAL image coordinates inside the sprite, and the bake rectangle
//     goes in the viewBox. Translating the shape to a local origin would move it through the
//     noise field and change how it dries.
//   * The bake rectangle is exactly the filter region, `[x-0.4w, y-0.4h, 1.8w, 1.8h]`. Those are
//     objectBoundingBox fractions, so the live render already clips each wash at 40% of that
//     shape's own bbox. Padding by the distance the paint could travel instead would let a
//     sliver — where 40% of a few pixels is less than that distance — spread further here than
//     it does on the page.

/** Rotates a point about a centre. */
function rotatePoint(x, y, cx, cy, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

// The box SVG would report for the shape itself, stroke excluded — which is what the filter
// region is a fraction of.
function geometryBox(shape) {
  if (shape.type === "circle") {
    return {x: shape.cx - shape.radius, y: shape.cy - shape.radius, w: shape.radius * 2, h: shape.radius * 2};
  }
  if (shape.type === "ellipse") {
    // In its own rotated frame: the `rotate(deg cx cy)` transform on the element establishes the
    // frame the filter runs inside, so the region is axis-aligned to the ellipse, not the page.
    return {x: shape.cx - shape.rx, y: shape.cy - shape.ry, w: shape.rx * 2, h: shape.ry * 2};
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of shape.points) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
}

function grow(box, fraction) {
  return {
    x: box.x - box.w * fraction,
    y: box.y - box.h * fraction,
    w: box.w * (1 + fraction * 2),
    h: box.h * (1 + fraction * 2),
  };
}

// The fraction `FILTER_REGION` asks for, read off the string so there is one source for it.
const ROOM = Math.abs(parseFloat(FILTER_REGION.x)) / 100;

// Where the sprite sits on the page. For a rotated ellipse the filter region is a tilted
// rectangle, so the sprite has to cover its bounding box.
function bakeRect(shape) {
  const region = grow(geometryBox(shape), ROOM);
  if (shape.type !== "ellipse" || !shape.rotate) return region;
  const corners = [
    [region.x, region.y],
    [region.x + region.w, region.y],
    [region.x + region.w, region.y + region.h],
    [region.x, region.y + region.h],
  ].map(([x, y]) => rotatePoint(x, y, shape.cx, shape.cy, shape.rotate));
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return {x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0};
}

// Grows the rectangle out to whole device pixels.
//
// Without this the sprites come out visibly right and measurably wrong — about 1.5% of pixels off
// by more than eight levels, with single pixels swinging by 200. Two causes, both from the same
// fractional rectangle. The sprite is rasterized on a pixel grid offset from the page's, so the
// filters are sampled at different subpixel positions; and `drawImage` to a fractional
// destination resamples the whole bitmap rather than blitting it. The wash ends in a
// `feColorMatrix` with an alpha row of `19 -9`, which is a near-vertical curve, so a sliver of a
// pixel's difference in coverage is the difference between nothing and full paint.
//
// Snapping outward rather than rounding, so the region never shrinks. It costs up to a pixel of
// transparent margin and changes no filter output: `<filter>` regions are fractions of the
// shape's own bounding box, not of the viewBox, so a wider view shows the same paint with more
// empty space around it.
function snapOut(rect, scale) {
  const x = Math.floor(rect.x * scale) / scale;
  const y = Math.floor(rect.y * scale) / scale;
  const right = Math.ceil((rect.x + rect.w) * scale) / scale;
  const bottom = Math.ceil((rect.y + rect.h) * scale) / scale;
  return {x, y, w: right - x, h: bottom - y};
}

// The point the piece turns about and travels to.
//
// The area centroid, not the middle of the bounding box. Pieces are triangles and trapezoids and some
// of them are thin, and a thin triangle's bbox centre can sit outside the triangle — spinning
// about a point you are not standing on reads as being swung on a rope rather than tumbling.
function anchorOf(shape) {
  if (shape.type === "circle" || shape.type === "ellipse") return {x: shape.cx, y: shape.cy};
  const points = shape.points;
  let twice = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    const cross = x0 * y1 - x1 * y0;
    twice += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  // A zero-area polygon has no centroid; its bbox centre is the only answer available.
  if (!twice) {
    const box = geometryBox(shape);
    return {x: box.x + box.w / 2, y: box.y + box.h / 2};
  }
  return {x: cx / (3 * twice), y: cy / (3 * twice)};
}

function attributesToMarkup(attributes) {
  return Object.entries(attributes)
    .map(([key, value]) => `${key}="${String(value).replace(/"/g, "&quot;")}"`)
    .join(" ");
}

// Whole-pixel width and height: `snapOut` already put the rectangle on the grid, and rounding
// here only clears the floating-point dust that would give a canvas a 119.99999px side.
function spriteSvg(shape, index, rect, {scale, grain, wobble, strokeWidth, fill}) {
  const {name, attributes} = shapeNode(shape, {fill, strokeWidth});
  const region = attributesToMarkup(FILTER_REGION);
  const paper = `p${index}`;
  const wash = `w${index}`;
  // No paper <rect>: the sprite has to be transparent where there is no paint. No
  // `mix-blend-mode` either — in an isolated document there is no backdrop for it to act on, and
  // multiply belongs on the canvas these are composited onto.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(rect.w * scale)}" height="${Math.round(rect.h * scale)}" viewBox="${rect.x} ${rect.y} ${rect.w} ${rect.h}">
<defs>
<filter id="${paper}" ${region}>${paperFilterMarkup(grain)}</filter>
<filter id="${wash}" ${region}>${washFilterMarkup(index, reachOf(shape, wobble))}</filter>
</defs>
<g filter="url(#${paper})"><${name} ${attributesToMarkup(attributes)} filter="url(#${wash})"/></g>
</svg>`;
}

async function rasterize(markup) {
  const blob = new Blob([markup], {type: "image/svg+xml;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    // `decode()` is the baseline rather than `createImageBitmap`, which Safari has never
    // supported for SVG blobs. The bitmap is an upgrade attempted afterwards, where it exists.
    await image.decode();
    if (typeof createImageBitmap === "function") {
      try {
        return await createImageBitmap(image);
      } catch {
        // Keep the decoded <img>; drawImage takes either.
      }
    }
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * @typedef {object} Sprite
 * @property {ImageBitmap|HTMLImageElement} bitmap  the piece, painted
 * @property {{x:number,y:number,w:number,h:number}} rect  where it belongs, in image coordinates
 * @property {{x:number,y:number}} anchor  the point it turns about and travels to
 * @property {number} index  its place in the original list, which fixes its wash seed
 * @property {string} region
 */

/**
 * Paints every shape and hands back the sprites, in the order they were given.
 *
 * Order matters twice over: `washFilterMarkup` seeds its noise from the index, so a piece keeps
 * its own grain only while the list stays put; and the compositor draws in this order, which is
 * the paint order the library already arranged.
 *
 * @param {Array<object>} shapes  `pieces` from `facePieces` — the face's pieces and its features
 * @param {object} options
 * @param {number} options.scale  bitmap pixels per image pixel
 * @param {(s: object) => string} options.palette  a `makePalette` scale
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<Sprite[]>}
 */
export async function bakeSprites(
  shapes,
  {scale = 1, palette, wobble = WASH.wobble, grain = WASH.grain, strokeWidth = WASH.strokeWidth, signal} = {},
) {
  // The same list `watercolor()` draws. It skips a piece that cannot be drawn, and since both
  // the seed and the paint order are the index into this list, baking from the unfiltered one
  // would put every later piece on a different grain than the picture it is checked against.
  const drawable = shapes.filter(isDrawable);
  const sprites = [];
  for (let index = 0; index < drawable.length; index++) {
    if (signal?.aborted) {
      // Anything already baked is a live ImageBitmap holding GPU memory, and nobody else has a
      // reference to it. Dropping the array without closing them leaks across every retake.
      closeSprites(sprites);
      throw new DOMException("baking cancelled", "AbortError");
    }
    const shape = drawable[index];
    const rect = snapOut(bakeRect(shape), scale);
    // A shape with no extent paints nothing on the page either, so it is skipped rather than
    // rasterized into a zero-sized canvas, which throws in some browsers.
    if (!(rect.w > 0 && rect.h > 0)) continue;
    const markup = spriteSvg(shape, index, rect, {
      scale,
      grain,
      wobble,
      strokeWidth,
      fill: colorOf(shape, palette),
    });
    const bitmap = await rasterize(markup);
    sprites.push({bitmap, rect, anchor: anchorOf(shape), index, region: shape.region});
  }
  // Checked again after the loop, not only at the top of it. An abort arriving during the last
  // rasterize let the loop finish normally and hand back a complete array, which the caller
  // then dropped on the floor — twenty live ImageBitmaps with no owner. One exit, one owner.
  if (signal?.aborted) {
    closeSprites(sprites);
    throw new DOMException("baking cancelled", "AbortError");
  }
  return sprites;
}

/**
 * Draws landed sprites — every piece home, no flight involved.
 *
 * Only the loop and the blend, deliberately: the canvas, its transform and the paper under it
 * are what genuinely differ between callers (one draws at the origin, one at a portrait's
 * offset inside a larger stage, one at a scale). An earlier version of this owned the
 * transform too and silently wiped the caller's `translate`.
 *
 * Shared because three harnesses each had their own copy of this loop, and this loop IS the
 * thing they exist to check: change how a landed sprite is drawn and each would have gone on
 * asserting against its own private idea of "landed", green while measuring the wrong thing.
 * `drawReveal` keeps its own version because it also has to place and turn each piece.
 */
export function compositeSprites(context, sprites) {
  context.globalAlpha = 1;
  context.globalCompositeOperation = "multiply";
  for (const sprite of sprites) {
    context.drawImage(sprite.bitmap, sprite.rect.x, sprite.rect.y, sprite.rect.w, sprite.rect.h);
  }
  context.globalCompositeOperation = "source-over";
}

/** Releases the bitmaps. Call it on teardown, and on every path that throws one away. */
export function closeSprites(sprites) {
  for (const sprite of sprites ?? []) {
    if (typeof sprite.bitmap?.close === "function") sprite.bitmap.close();
  }
}
