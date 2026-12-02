import {randomLcg} from "d3-random";
import {PAPER} from "../../shared/watercolor.js";

// The pieces arriving.
//
// Every piece starts off the edge of the frame, on the ray that runs from the middle of the
// picture out through the place it belongs, and travels in to land exactly there. Near the
// middle first, the edges last, so the face assembles outward. After the Genuary 26/1 sketch,
// which does the same thing with packed circles of a character.
//
// The sprites are already painted — see watercolorSprites.js for why they have to be — so this
// only ever moves bitmaps, and the frame it stops on is the picture `renderWatercolor` draws.
// That equality is the whole design, and it holds only because every quantity animated here
// reaches its identity value at exactly u = 1: translate is the anchor, rotation is zero, alpha
// is one. Add an overshoot or a scale and it must land on 1 too, or the final frame is a
// resampled, slightly soft version of the right answer.

const DEFAULTS = {
  // ~2.1s all in. The sketch's `hypot(x, y) * 10` ms gives four to seven seconds depending on
  // how big the photograph happens to be, which is a strange thing for the choreography to
  // depend on, so this is normalized and then given a fixed budget.
  stagger: 900,
  duration: 950,
  jitter: 300,
  spin: 0.6,
  // Faded in rather than switched: the pieces multiply, so two in flight over the same spot
  // darken each other. Ramping alpha keeps that from reading as a bruise, and unlike changing
  // the blend mode partway it has no moment where the picture jumps. Exactly 1 on landing.
  floorAlpha: 0.3,
  maxDpr: 2,
  seed: 42,
  // Off by default: a portrait somebody just made should stay where it landed.
  loop: false,
  loopPause: 2600,
};

const easeOutCubic = (u) => 1 - (1 - u) ** 3;
const clamp01 = (u) => (u < 0 ? 0 : u > 1 ? 1 : u);

// Where a piece comes in from.
//
// Not a circle around the picture. A circumscribed circle is as far from the middle in every
// direction, which on a tall phone frame sends a piece belonging near the left edge on an absurd
// journey compared with one near the top. Travelling out along the piece's own ray keeps the
// distance proportional to how far out it actually sits.
//
// How far along that ray is the part worth getting right, and the obvious answer is wrong. Push
// out by the sprite's half-diagonal and a piece leaving straight up clears the frame, while one
// leaving diagonally does not: measured square to the edge it exits, a diagonal push is shorter
// than it looks, so the piece starts tangent to the frame or with a corner still showing. The
// brief is that they come from outside, so this solves for the distance instead — where along
// the ray does this piece's bounding circle first clear each edge, and which edge does it clear
// first. That answer is exact in every direction.
function launchPoint(anchor, sprite, width, height, random) {
  const cx = width / 2;
  const cy = height / 2;
  let vx = anchor.x - cx;
  let vy = anchor.y - cy;

  // The nose sits within a pixel or two of the middle of the picture, so it has no direction to
  // come from. A seeded angle keeps it deterministic rather than arbitrary.
  if (Math.hypot(vx, vy) < 1e-6) {
    const angle = random() * Math.PI * 2;
    vx = Math.cos(angle);
    vy = Math.sin(angle);
  }

  // The circumscribed radius, so the bound holds whatever the piece's spin happens to be, plus a
  // little daylight. Solving for tangency alone starts the piece exactly on the edge, which is
  // outside by the letter and on screen looks like it was waiting there.
  const radius = 0.5 * Math.hypot(sprite.rect.w, sprite.rect.h) + Math.min(width, height) * 0.03;
  // The smallest multiple of the ray that puts the whole sprite past an edge. Each candidate is
  // the exact crossing for one edge; only edges the ray actually heads towards can be crossed.
  const crossings = [];
  if (vx < 0) crossings.push((-radius - cx) / vx);
  if (vx > 0) crossings.push((width + radius - cx) / vx);
  if (vy < 0) crossings.push((-radius - cy) / vy);
  if (vy > 0) crossings.push((height + radius - cy) / vy);
  const scale = Math.min(...crossings.filter((s) => s > 0));

  return {x: cx + vx * scale, y: cy + vy * scale};
}

// When each piece sets off.
//
// Distance from the middle alone is what the sketch used, and with two thousand circles it
// reads beautifully. With twenty pieces it clumps: the hair and the coat all sit at roughly the
// same radius and arrive within a few frames of one another. Blending in the rank by distance
// spreads them evenly however they happen to be distributed, while the distance term keeps the
// outward direction of travel that makes it look like assembly rather than a shuffle.
function schedule(sprites, width, height, options, random) {
  const cx = width / 2;
  const cy = height / 2;
  const distances = sprites.map((s) => Math.hypot(s.anchor.x - cx, s.anchor.y - cy));
  const far = Math.max(...distances, 1);
  const order = distances
    .map((d, i) => [d, i])
    .sort((a, b) => a[0] - b[0])
    .map(([, i]) => i);
  const rank = new Array(sprites.length);
  order.forEach((index, position) => {
    rank[index] = sprites.length > 1 ? position / (sprites.length - 1) : 0;
  });

  return sprites.map((sprite, i) => {
    const mix = 0.6 * (distances[i] / far) + 0.4 * rank[i];
    return {
      sprite,
      start: launchPoint(sprite.anchor, sprite, width, height, random),
      spin: (random() * 2 - 1) * options.spin,
      delay: options.stagger * mix ** 0.9,
      duration: options.duration + random() * options.jitter,
    };
  });
}

/**
 * Works out where every piece starts, when it sets off and how far it tumbles.
 *
 * Separate from the running of it so a frame at any moment can be drawn on demand — which is
 * what lets the choreography be looked at as a filmstrip, and what lets a test assert that the
 * frame at the end is exactly the landed picture rather than nearly it.
 */
export function planReveal(sprites, opts = {}) {
  const options = {...DEFAULTS, ...opts};
  return schedule(sprites, options.width, options.height, options, randomLcg(options.seed));
}

/**
 * Draws one frame, and returns how many pieces have landed.
 *
 * At an elapsed time past the last arrival every piece is at u = 1, where the easing is exactly
 * 1: the translation is the anchor, the rotation is zero and the alpha is one. So the frame this
 * draws then is the landed picture, with nothing left over from the journey.
 */
export function drawReveal(context, plan, elapsed, opts = {}) {
  const options = {...DEFAULTS, ...opts};
  const {width, height, fit = 1, dpr = 1} = options;

  context.setTransform(fit * dpr, 0, 0, fit * dpr, 0, 0);
  context.globalCompositeOperation = "source-over";
  context.globalAlpha = 1;
  context.fillStyle = PAPER;
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = "multiply";

  let landed = 0;
  for (const item of plan) {
    const u = clamp01((elapsed - item.delay) / item.duration);
    if (u >= 1) landed++;
    if (u <= 0) continue;
    const e = easeOutCubic(u);
    const {sprite} = item;
    const x = item.start.x + (sprite.anchor.x - item.start.x) * e;
    const y = item.start.y + (sprite.anchor.y - item.start.y) * e;
    const angle = item.spin * (1 - e);

    // Most pieces are off the picture for most of their flight, and a multiply-blended
    // drawImage of something entirely outside the frame still costs its pixels.
    const radius = 0.5 * Math.hypot(sprite.rect.w, sprite.rect.h);
    if (x + radius < 0 || y + radius < 0 || x - radius > width || y - radius > height) continue;

    context.globalAlpha = options.floorAlpha + (1 - options.floorAlpha) * e;
    context.save();
    context.translate(x, y);
    if (angle) context.rotate(angle);
    context.drawImage(
      sprite.bitmap,
      sprite.rect.x - sprite.anchor.x,
      sprite.rect.y - sprite.anchor.y,
      sprite.rect.w,
      sprite.rect.h,
    );
    context.restore();
  }

  // Left clean for whoever draws next, and so the final frame is not sitting in multiply.
  context.globalAlpha = 1;
  context.globalCompositeOperation = "source-over";
  return landed;
}

/**
 * Runs the reveal and returns a disposer, the same contract bio-glyph's Fourier animator used,
 * so it drops straight into a React effect's return value.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {Array<import("./watercolorSprites.js").Sprite>} sprites
 * @param {object} opts  `width`/`height` are the picture's own dimensions, which is the
 *   coordinate space the sprites are in; everything is drawn in it and the canvas is scaled to
 *   suit, so no caller has to convert anything.
 * @returns {() => void}
 */
export function startFacetReveal(canvas, sprites, opts = {}) {
  const options = {...DEFAULTS, ...opts};
  const {width, height} = options;
  const context = canvas.getContext("2d");

  // Backing store in device pixels, drawing in picture coordinates. Clamped because a 3x phone
  // asked to composite twenty large bitmaps under a multiply blend is doing nine times the work
  // of a 1x one for a difference nobody can see on paper texture.
  const dpr = Math.max(1, Math.min(options.devicePixelRatio ?? window.devicePixelRatio ?? 1, options.maxDpr));
  // Laid-out size in, backing store out. The element's own width and height are left entirely
  // to CSS — writing an inline height here was overriding the stylesheet, which is how the
  // front page quietly stayed at the 300px a canvas defaults to. The aspect is held by an
  // `aspect-ratio` on the element instead, which CSS can reason about.
  const cssWidth = canvas.clientWidth || canvas.parentElement?.getBoundingClientRect().width || width;
  const fit = cssWidth / width;
  canvas.width = Math.round(width * fit * dpr);
  canvas.height = Math.round(height * fit * dpr);

  const plan = planReveal(sprites, options);

  let raf = 0;
  let cancelled = false;
  let begun = 0;

  const step = (now) => {
    if (!begun) begun = now;
    const elapsed = now - begun;
    const landed = drawReveal(context, plan, elapsed, {...options, fit, dpr});

    if (options.onProgress) options.onProgress(landed / Math.max(1, plan.length));

    if (landed === plan.length) {
      if (options.onComplete) options.onComplete();
      // Looping is for the front page, where the example is an invitation rather than a result:
      // it settles, holds long enough to be read as a picture, and goes again. A loop with no
      // hold is a fidget — the whole point of the flight is the face it leaves behind.
      if (options.loop && !cancelled) {
        const settled = elapsed;
        raf = requestAnimationFrame(function hold(then) {
          if (cancelled) return;
          if (then - now < options.loopPause) {
            raf = requestAnimationFrame(hold);
            return;
          }
          begun = then;
          void settled;
          raf = requestAnimationFrame(step);
        });
        return;
      }
      raf = 0;
      return;
    }
    if (!cancelled) raf = requestAnimationFrame(step);
  };

  raf = requestAnimationFrame(step);

  return () => {
    cancelled = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
}
