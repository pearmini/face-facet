// The reveal, laid out as a filmstrip, and checked against where it is supposed to end.
//
//   /reveal.html?name=portraitMan&frames=9
//
// Two jobs. It draws the flight at chosen moments so the choreography can be judged by looking
// at it rather than by watching it go past; and it asserts the thing the whole sprite approach
// rests on — that the frame after everything lands is exactly the landed picture, with nothing
// left over from the journey. Runs off a fixture, so no models, no camera, no photograph.

import {faceShapes} from "../src/shapes.js";
import {bakeSprites, closeSprites} from "../app/src/watercolorSprites.js";
import {drawReveal, planReveal} from "../app/src/revealAnimation.js";
import {PAPER, domainOf, makePalette} from "../shared/watercolor.js";

const url = new URL(location);
const name = url.searchParams.get("name") ?? "portraitMan";
const frames = Number(url.searchParams.get("frames") ?? 9);

const out = document.getElementById("out");
const strip = document.getElementById("strip");

const outline = await fetch(`/fixtures/${name}.outline.json`).then((r) => r.json());
const options = outline.options ?? {};
const {triangles} = faceShapes(outline, options);
const {width, height} = outline;

const palette = makePalette(domainOf(triangles));
const sprites = await bakeSprites(triangles, {scale: 1, palette});
const plan = planReveal(sprites, {width, height});

// A stand-in window, with the portrait centred in one about half again its size — roughly how
// the page lays it out. The reveal draws across the whole window now, so the harness has to
// give it one.
const stage = {w: Math.round(width * 1.6), h: Math.round(height * 1.6)};
const layout = {
  stage,
  portrait: {x: Math.round((stage.w - width) / 2), y: Math.round((stage.h - height) / 2), w: width, h: height},
};

// When the last piece is home, so the strip spans the whole flight and the final frame is taken
// past the end rather than at a guess.
const settled = Math.max(...plan.map((item) => item.delay + item.duration));

function frameAt(elapsed) {
  const canvas = document.createElement("canvas");
  canvas.width = stage.w;
  canvas.height = stage.h;
  const context = canvas.getContext("2d");
  const landed = drawReveal(context, plan, elapsed, {width, height, layout});
  return {canvas, landed};
}

const shots = [];
for (let i = 0; i < frames; i++) {
  const t = (settled * i) / (frames - 1);
  const {canvas, landed} = frameAt(t);
  canvas.style.width = `${Math.round(900 / frames)}px`;
  canvas.style.height = "auto";
  canvas.title = `${Math.round(t)}ms`;
  strip.append(canvas);
  shots.push({t: Math.round(t), landed});
}

// The picture as it should be once everything is home: every sprite at its anchor, unturned,
// at full strength — the same compositing test/sprites.js already proved equals the page's own
// watercolour render. If the animation's last frame matches this, the flight lands on the
// picture rather than near it.
function settledPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = stage.w;
  canvas.height = stage.h;
  const context = canvas.getContext("2d");
  context.fillStyle = PAPER;
  context.fillRect(0, 0, stage.w, stage.h);
  // Same origin the animator draws at, so this is the picture in the same place on the paper.
  context.translate(layout.portrait.x, layout.portrait.y);
  context.globalCompositeOperation = "multiply";
  for (const sprite of sprites) {
    context.drawImage(sprite.bitmap, sprite.rect.x, sprite.rect.y, sprite.rect.w, sprite.rect.h);
  }
  return canvas;
}

function differs(a, b) {
  const pa = a.getContext("2d").getImageData(0, 0, a.width, a.height).data;
  const pb = b.getContext("2d").getImageData(0, 0, b.width, b.height).data;
  let worst = 0;
  let count = 0;
  for (let i = 0; i < pa.length; i++) {
    const d = Math.abs(pa[i] - pb[i]);
    if (d > worst) worst = d;
    if (d > 0) count++;
  }
  return {worst, count};
}

const last = frameAt(settled + 1).canvas;
const landing = differs(last, settledPicture());

// How much of the flight happens off the edge of the picture, which is what makes the pieces
// look like they come from outside rather than fading up in place.
// Off the WINDOW, not merely off the picture: that is the claim now, and it is the one that
// stops a piece appearing at an edge instead of arriving from beyond it. Measured by drawing
// the first frame and asking how many pieces put any ink on the canvas at all.
const firstFrame = frameAt(0).canvas;
const blank = (() => {
  const c = document.createElement("canvas");
  c.width = stage.w;
  c.height = stage.h;
  const x = c.getContext("2d");
  x.fillStyle = PAPER;
  x.fillRect(0, 0, stage.w, stage.h);
  return c;
})();
const launched = differs(firstFrame, blank).count === 0 ? plan.length : 0;

const report = {
  name,
  pieces: sprites.length,
  settled: Math.round(settled),
  firstArrival: Math.round(Math.min(...plan.map((i) => i.delay + i.duration))),
  startsOffWindow: `${launched}/${plan.length}`,
  landingWorstChannel: landing.worst,
  landingChannelsDiffering: landing.count,
  frames: shots,
};
out.textContent = Object.entries(report)
  .filter(([k]) => k !== "frames")
  .map(([k, v]) => `${k}: ${v}`)
  .join("\n");

window.__reveal = report;
closeSprites(sprites);
