// Every fixture drawn as the app would show it, side by side, for choosing one.
import {facePieces} from "../src/shapes.js";
import {bakeSprites, closeSprites, compositeSprites} from "../app/src/watercolorSprites.js";
import {PAPER, domainOf, makePalette} from "../shared/watercolor.js";

const names = [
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
];
const sheet = document.getElementById("sheet");
const counts = {};

for (const name of names) {
  const outline = await fetch(`/fixtures/${name}.outline.json`).then((r) => r.json());
  const {pieces} = facePieces(outline, outline.options ?? {});
  const {width, height} = outline;
  const sprites = await bakeSprites(pieces, {scale: 1, palette: makePalette(domainOf(pieces))});
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, height);
  compositeSprites(ctx, sprites);
  closeSprites(sprites);
  const box = document.createElement("figure");
  box.style.cssText = "margin:0;width:270px";
  canvas.style.cssText = "width:100%;height:auto;display:block";
  const cap = document.createElement("figcaption");
  cap.textContent = `${name} — ${pieces.length} shapes`;
  box.append(canvas, cap);
  sheet.append(box);
  counts[name] = pieces.length;
}
window.__gallery = counts;
