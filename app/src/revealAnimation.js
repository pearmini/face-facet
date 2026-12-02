import {randomLcg} from "d3-random";
import {PAPER} from "../../shared/watercolor.js";

// The pieces arriving.
//
// Every piece starts off the edge of the WINDOW, on the ray that runs from the middle of the
// portrait out through the place it belongs, and travels in to land exactly there. Near the
// middle first, the edges last, so the face assembles outward. After the Genuary 26/1 sketch,
// which does the same thing with packed circles of a character.
//
// The canvas is the whole window, lying under the page, and the portrait is drawn into the slot
// the layout reserved for it. That is the point: a canvas the size of the picture has an edge,
// and a piece crossing an edge appears rather than arrives. Margin does not fix it — margin
// only moves the edge — so there is no edge inside the window at all.
//
// Opacity is the other half. A piece is nothing out at the rim and reaches full strength exactly
// as it crosses into the picture, so the fade finishes where the portrait begins.
//
// The sprites are already painted — see watercolorSprites.js for why they have to be — so this
// only ever moves bitmaps, and the frame it stops on is the picture `renderWatercolor` draws.
// That equality holds because every quantity animated here reaches its identity value at exactly
// u = 1: translate is the anchor, rotation is zero, alpha is one.

const DEFAULTS = {
  // ~2.1s all in. The sketch's `hypot(x, y) * 10` ms gives four to seven seconds depending on
  // how big the photograph happens to be, which is a strange thing for the choreography to
  // depend on, so this is normalized and then given a fixed budget.
  stagger: 900,
  duration: 950,
  jitter: 300,
  spin: 0.6,
  // How far out from the picture a piece fades up, as a fraction of its shorter side. Measured
  // from the picture's edge, not along the piece's own journey: the easing is cubic-out, so a
  // piece is two-thirds of the way home a third of the way through, and fading on elapsed time
  // leaves it largely opaque while still far out. Distance does what it says.
  fade: 0.55,
  maxDpr: 2,
  seed: 42,
  // Off by default: a portrait somebody just made should stay where it landed.
  loop: false,
  // Long enough that the face is the resting state and the flight is the interruption, rather
  // than the other way round. At a couple of seconds the page reads as something in constant
  // motion, which is tiring to stand in front of and hard to look at while deciding what to do.
  loopPause: 7000,
};

const easeOutCubic = (u) => 1 - (1 - u) ** 3;
const clamp01 = (u) => (u < 0 ? 0 : u > 1 ? 1 : u);
// Eased at both ends, so a piece neither snaps into existence at the edge of its fade nor
// finishes the last few percent of its opacity in a rush.
const smoothstep = (t) => t * t * (3 - 2 * t);

/**
 * Where each piece comes from, and when it sets off.
 *
 * Only the direction is settled here, not the launch point. A full-window canvas gets resized
 * as a matter of course, and a plan with distances baked into it would then be sending pieces
 * from the wrong places; the crossing is solved per frame against whatever the window is now.
 */
export function planReveal(sprites, opts = {}) {
  const options = {...DEFAULTS, ...opts};
  const {width, height} = options;
  const random = randomLcg(options.seed);
  const cx = width / 2;
  const cy = height / 2;

  const distances = sprites.map((s) => Math.hypot(s.anchor.x - cx, s.anchor.y - cy));
  const far = Math.max(...distances, 1);
  const rank = new Array(sprites.length);
  distances
    .map((d, i) => [d, i])
    .sort((a, b) => a[0] - b[0])
    .forEach(([, index], position) => {
      rank[index] = sprites.length > 1 ? position / (sprites.length - 1) : 0;
    });

  return sprites.map((sprite, i) => {
    let dx = sprite.anchor.x - cx;
    let dy = sprite.anchor.y - cy;
    // The nose sits within a pixel or two of the middle of the picture, so it has no direction
    // to come from. A seeded angle keeps it deterministic rather than arbitrary.
    if (Math.hypot(dx, dy) < 1e-6) {
      const angle = random() * Math.PI * 2;
      dx = Math.cos(angle);
      dy = Math.sin(angle);
    }

    // Distance from the middle alone is what the sketch used, and with two thousand circles it
    // reads beautifully. With twenty pieces it clumps: the hair and the coat sit at roughly the
    // same radius and arrive within a few frames of each other. Blending in the rank spreads
    // them evenly however they are distributed, while the distance term keeps the outward
    // direction of travel that makes it look like assembly rather than a shuffle.
    const mix = 0.6 * (distances[i] / far) + 0.4 * rank[i];
    return {
      sprite,
      dir: {x: dx, y: dy},
      spin: (random() * 2 - 1) * options.spin,
      delay: options.stagger * mix ** 0.9,
      duration: options.duration + random() * options.jitter,
    };
  });
}

// How far along the ray the whole sprite first clears the rim.
//
// Solved per edge rather than by pushing out a fixed distance: a fixed push clears the rim only
// where the ray is perpendicular to the edge it exits, and on a diagonal the piece would start
// still showing. Each candidate is the exact crossing for one edge, and only edges the ray
// heads towards can be crossed.
function launchPoint(dir, radius, rim, centre) {
  const crossings = [];
  if (dir.x < 0) crossings.push((rim.left - radius - centre.x) / dir.x);
  if (dir.x > 0) crossings.push((rim.right + radius - centre.x) / dir.x);
  if (dir.y < 0) crossings.push((rim.top - radius - centre.y) / dir.y);
  if (dir.y > 0) crossings.push((rim.bottom + radius - centre.y) / dir.y);
  const scale = Math.min(...crossings.filter((s) => s > 0));
  return {x: centre.x + dir.x * scale, y: centre.y + dir.y * scale};
}

/** How far a point lies outside the picture; zero once it is inside. */
function outsideBy(x, y, width, height) {
  const dx = Math.max(0, -x, x - width);
  const dy = Math.max(0, -y, y - height);
  return Math.hypot(dx, dy);
}

/**
 * Draws one frame across the whole canvas, and returns how many pieces have landed.
 *
 * `layout` is in CSS pixels: `stage` is the canvas, `portrait` is the rectangle inside it the
 * picture occupies — wherever the page laid its slot out. Everything else works in picture
 * coordinates, so nothing but this function has to know about either.
 */
export function drawReveal(context, plan, elapsed, {width, height, layout, dpr = 1, fade: fadeOf = DEFAULTS.fade}) {
  const {stage, portrait} = layout;
  const scale = portrait.w / width;
  const fade = Math.min(width, height) * fadeOf;

  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = "source-over";
  context.globalAlpha = 1;
  context.fillStyle = PAPER;
  context.fillRect(0, 0, stage.w * dpr, stage.h * dpr);

  // Picture coordinates from here on, with the origin at the portrait's top-left corner.
  context.setTransform(scale * dpr, 0, 0, scale * dpr, portrait.x * dpr, portrait.y * dpr);
  context.globalCompositeOperation = "multiply";

  // The window, in those same coordinates, so a piece can be launched from beyond it.
  const rim = {
    left: -portrait.x / scale,
    top: -portrait.y / scale,
    right: (stage.w - portrait.x) / scale,
    bottom: (stage.h - portrait.y) / scale,
  };
  const centre = {x: width / 2, y: height / 2};

  let landed = 0;
  for (const item of plan) {
    const u = clamp01((elapsed - item.delay) / item.duration);
    if (u >= 1) landed++;
    if (u <= 0) continue;
    const e = easeOutCubic(u);
    const {sprite} = item;
    const radius = 0.5 * Math.hypot(sprite.rect.w, sprite.rect.h);
    const start = launchPoint(item.dir, radius, rim, centre);
    const x = start.x + (sprite.anchor.x - start.x) * e;
    const y = start.y + (sprite.anchor.y - start.y) * e;

    // Full strength from the picture's edge inwards, nothing at all beyond the fade. Exactly 1
    // once inside, which is what keeps the landed frame identical to the still picture.
    const away = outsideBy(x, y, width, height);
    if (away >= fade) continue;
    const alpha = away <= 0 ? 1 : smoothstep(1 - away / fade);

    context.globalAlpha = alpha;
    context.save();
    context.translate(x, y);
    const angle = item.spin * (1 - e);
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
  context.setTransform(1, 0, 0, 1, 0, 0);
  return landed;
}

/**
 * Runs the reveal and returns a disposer, the same contract bio-glyph's Fourier animator used,
 * so it drops straight into a React effect's return value.
 *
 * `layout()` is called every frame and gives the canvas size and the portrait's rectangle
 * within it, both in CSS pixels. A function rather than a value, because the window can change
 * shape while the pieces are in the air.
 */
export function startFacetReveal(canvas, sprites, opts = {}) {
  const options = {...DEFAULTS, ...opts};
  const context = canvas.getContext("2d");
  const dpr = Math.max(1, Math.min(window.devicePixelRatio ?? 1, options.maxDpr));
  const plan = planReveal(sprites, options);
  // When the last piece is home. Any elapsed time past this draws the landed picture, which is
  // what a redraw after a resize needs.
  const settledAt = Math.max(...plan.map((item) => item.delay + item.duration));

  let raf = 0;
  let cancelled = false;
  let begun = 0;

  // Draws one frame, after making the backing store match the box it is displayed in.
  //
  // The size comes from the canvas's own client box, not from `window.innerWidth`. On a phone
  // those are different numbers — the browser chrome moves `innerHeight` around — and the slot
  // position comes from `getBoundingClientRect`, so taking the two from different rectangles
  // put the portrait somewhere other than the hole the layout reserved for it.
  const paint = (elapsed) => {
    const layout = options.layout();
    // Only written when it actually changed: assigning the same value back clears the canvas,
    // which would blank it every single frame.
    const w = Math.round(layout.stage.w * dpr);
    const h = Math.round(layout.stage.h * dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const landed = drawReveal(context, plan, elapsed, {...options, layout, dpr});
    return {landed, layout};
  };

  // The frame loop is the only thing that reads the layout, and it stops once everything has
  // landed — so a rotate or a resize after that left the picture at its old size and origin
  // while the slot moved with the page, and the download was cropped from that stale frame.
  // The hold between loops had the same gap, for all seven seconds of it.
  const onResize = () => {
    if (cancelled || raf !== 0) return;
    paint(settledAt + 1);
  };
  window.addEventListener("resize", onResize);
  window.addEventListener("orientationchange", onResize);

  const stop = () => {
    cancelled = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    window.removeEventListener("resize", onResize);
    window.removeEventListener("orientationchange", onResize);
  };

  // Somebody who has asked the operating system for less motion gets the picture, not the
  // flight. The spinner already honours this; the reveal did not, and the front page loops —
  // so for that reader it was the one thing on the page that never came to rest.
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    const {layout} = paint(settledAt + 1);
    if (options.onComplete) options.onComplete({canvas, layout, dpr});
    return stop;
  }

  const step = (now) => {
    if (!begun) begun = now;
    const {landed, layout} = paint(now - begun);

    if (landed === plan.length) {
      if (options.onComplete) options.onComplete({canvas, layout, dpr});
      // Looping is for the front page, where the example is an invitation rather than a result:
      // it settles, holds long enough to be read as a picture, and goes again. A loop with no
      // hold is a fidget — the whole point of the flight is the face it leaves behind.
      if (options.loop && !cancelled) {
        raf = requestAnimationFrame(function hold(then) {
          if (cancelled) return;
          if (then - now < options.loopPause) {
            raf = requestAnimationFrame(hold);
            return;
          }
          begun = then;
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
  return stop;
}

/**
 * Cuts the portrait out of the full-window canvas.
 *
 * What the canvas holds is a small picture adrift in a great deal of paper, so anything that
 * leaves — a download, a thumbnail for the archive — wants this rather than the canvas.
 */
export function cropPortrait(canvas, layout, dpr) {
  const {portrait} = layout;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(portrait.w * dpr));
  out.height = Math.max(1, Math.round(portrait.h * dpr));
  out
    .getContext("2d")
    .drawImage(
      canvas,
      Math.round(portrait.x * dpr),
      Math.round(portrait.y * dpr),
      out.width,
      out.height,
      0,
      0,
      out.width,
      out.height,
    );
  return out;
}
