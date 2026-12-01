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

// When the last piece is home, so the strip spans the whole flight and the final frame is taken
// past the end rather than at a guess.
const settled = Math.max(...plan.map((item) => item.delay + item.duration));

function frameAt(elapsed) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const landed = drawReveal(context, plan, elapsed, {width, height});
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
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.fillStyle = PAPER;
  context.fillRect(0, 0, width, height);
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
const launched = plan.filter((item) => {
  const r = 0.5 * Math.hypot(item.sprite.rect.w, item.sprite.rect.h);
  const {x, y} = item.start;
  return x + r < 0 || y + r < 0 || x - r > width || y - r > height;
}).length;

const report = {
  name,
  pieces: sprites.length,
  settled: Math.round(settled),
  firstArrival: Math.round(Math.min(...plan.map((i) => i.delay + i.duration))),
  startsOffFrame: `${launched}/${plan.length}`,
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
