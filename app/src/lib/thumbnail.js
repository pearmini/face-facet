import {watercolor} from "../../../shared/watercolor.js";
import {getSupabase} from "./supabase.js";

// The card's picture, painted once instead of on every visit.
//
// A gallery card used to be an `<svg>` carrying a paper filter and a four-octave turbulence
// wash per piece. Measured on the live gallery while the show filled it: 93 cards, 1,742
// `feTurbulence` filters, 13,968 DOM nodes — rebuilt in every browser, every visit, to arrive
// at a picture that has not changed since the row was written. This renders it once, at save
// time, and the grid shows an `<img>`.
//
// Painted by `watercolor()`, the same function the SVG download calls, rather than by anything
// written for this: a thumbnail drawn by a second renderer is a thumbnail that can disagree
// with the portrait it stands for.
const BUCKET = "thumbs";

/** 480px: cards display at about 234, and a retina phone wants twice that. ~11 KB as WebP. */
const SIZE = 480;

// WebP, measured against the same card: 11 KB where PNG is 77 KB. Ninety of those is the
// difference between a gallery that costs a megabyte and one that costs seven.
const TYPE = "image/webp";
const QUALITY = 0.85;

/**
 * Paint a portrait into a small square image.
 *
 * @param {{pieces: unknown[], width: number, height: number, paletteDomain?: unknown}} card
 * @param {number} size edge length in pixels
 * @returns {Promise<Blob>} a WebP of the card as the grid crops it
 */
export async function renderThumb(card, size = SIZE) {
  const svg = watercolor(card.pieces, {
    width: card.width,
    height: card.height,
    domain: Array.isArray(card.paletteDomain) ? card.paletteDomain : undefined,
    // The card's own viewBox has no padding, and `watercolor` pads by 24 for the download,
    // where a wash pushed past the frame would otherwise be cut. Padding here would shrink the
    // face inside the square and the thumbnail would not match the card it replaces.
    pad: 0,
  });
  // `slice` is SVG's `object-fit: cover`, anchored to the top — the same crop
  // Watercolor.jsx asks for, so the image lands where the drawing used to.
  svg.setAttribute("preserveAspectRatio", "xMidYMin slice");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);

  const markup = new XMLSerializer().serializeToString(svg);
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    // A broken picture must not look like a successful upload of nothing.
    image.onerror = () => reject(new Error("the portrait could not be rasterized"));
    // A data URL rather than a blob URL: an SVG loaded cross-origin — which a blob URL counts
    // as for tainting purposes in some browsers — would taint the canvas and `toBlob` would
    // throw a security error instead of returning the picture.
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  });

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  canvas.getContext("2d").drawImage(image, 0, 0, size, size);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, TYPE, QUALITY));
  if (!blob) throw new Error("the thumbnail came back empty");
  // `toBlob` does not fail on a format it cannot encode — it quietly hands back a PNG. An
  // older Safari would then have produced PNG bytes uploaded under a WebP content type, and
  // the `thumbs` bucket takes WebP only, so the lie would have been stored rather than
  // refused. Said plainly instead: no thumbnail here, and the card paints from `pieces`.
  if (blob.type !== TYPE) throw new Error(`this browser encoded ${blob.type}, not ${TYPE}`);
  return blob;
}

/**
 * Put a rendered thumbnail where the grid can fetch it.
 *
 * @param {Blob} blob from `renderThumb`
 * @returns {Promise<string>} the public URL
 */
export async function uploadThumb(blob) {
  const supabase = getSupabase();
  if (!supabase) throw new Error("the gallery is not configured");

  // A name nobody else can land on, and not the row's id: the row does not exist yet. It cannot
  // — there is deliberately no update policy on `facets`, so the URL has to be in hand before
  // the insert rather than written back after it.
  const path = `${crypto.randomUUID()}.webp`;
  // The blob's own type, not the constant: they agree because `renderThumb` checks that they
  // do, and taking it from the blob means a mismatch can never be uploaded under a label.
  const {error} = await supabase.storage.from(BUCKET).upload(path, blob, {contentType: blob.type});
  if (error) throw error;

  // Public bucket, so this is string assembly rather than a request.
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
