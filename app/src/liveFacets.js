// The camera, traced over and over.
//
// The technique is Toph Tucker's, from https://observablehq.com/@tophtucker/face-faceting-live:
// grab a frame, trace it, draw it, and start the next one the moment that finished. The loop
// never tries to keep up with the camera — it awaits the trace — so what comes out is stop
// motion rather than a slow video, and that is the whole effect.
//
// Live SVG here, not the baked sprites the reveal flies. app/README.md explains that a filtered
// element which MOVES swims through `feTurbulence`, because the noise is evaluated in user
// space. Nothing moves here: each frame is built at rest and replaces the last one whole. The
// washes do shimmer between frames, since the next frame samples the noise wherever the shape
// has got to — that is the texture, not a fault.

import {facePieces, traceFace} from "face-facet";
import {domainOf, watercolor} from "../../shared/watercolor.js";
import {captureFromVideo} from "./capture.js";

const LOOKING = "Looking for a face…";

/** Resolves once the video has a frame to give. */
function firstFrame(video) {
  if (video.readyState >= 2) return Promise.resolve();
  return new Promise((resolve) => video.addEventListener("loadeddata", resolve, {once: true}));
}

/**
 * Runs the loop until `stop()`.
 *
 * `video` is the element carrying the camera; `host` is the element the picture is dropped into.
 * Shaped like `startFacetReveal` — plain DOM and async, with React kept outside.
 *
 * `stop()` cannot cancel a trace already in flight: nothing in the library is abortable, and a
 * trace is seconds long. It sets the flag and returns. The camera is stopped by the caller and
 * at once, so the light goes out straight away and the last trace finishes into a result that
 * nobody reads.
 */
export function startLiveFacets(video, host, {onFrame, onStatus} = {}) {
  let stopped = false;
  // Resolved by `stop()`, and raced against both waits. Without it the loop parks on a frame
  // that may never come — a hidden tab stops firing `requestAnimationFrame`, and a camera that
  // never produced a frame never fires `loadeddata` — and the closure, with the video and the
  // host in it, is held for as long as that lasts.
  let release;
  const halted = new Promise((resolve) => (release = resolve));

  // Grown, never rebuilt. `watercolor` hands out colours in the order the features reach it, so
  // the frame where a hat stops being detected would renumber everything after it and the whole
  // picture would change colour. This is what `paletteDomain` does for a stored portrait.
  const domain = [];

  (async () => {
    await Promise.race([firstFrame(video), halted]);
    while (!stopped) {
      try {
        const {canvas, width, height} = captureFromVideo(video);
        const traced = await traceFace(canvas);
        if (stopped) break;
        if (!traced.outlines) {
          onStatus?.(LOOKING);
        } else {
          const {pieces} = facePieces(traced.outlines, {});
          for (const feature of domainOf(pieces)) if (!domain.includes(feature)) domain.push(feature);

          const svg = watercolor(pieces, {width, height, domain, pad: 0});
          // The box is the host's, not the picture's: the viewBox already carries the shape.
          svg.removeAttribute("width");
          svg.removeAttribute("height");
          svg.style.cssText = "width:100%;height:100%;display:block";
          host.replaceChildren(svg);

          onStatus?.(null);
          // `traced` itself is dropped here. It carries `debug.segmentation`, which is megabytes
          // of raw masks, and holding the last frame's would mean holding them for the whole show.
          //
          // The colour order goes out as a COPY, and it has to: the list here keeps growing, and
          // a kept frame holding the live one would be recoloured by a feature found after it
          // was kept.
          onFrame?.({width, height, pieces, outlines: traced.outlines, paletteDomain: [...domain]});
        }
      } catch (error) {
        // One bad frame must not end the show.
        onStatus?.(error.message);
      }
      // A breath between frames, so a fast machine still yields to the page.
      await Promise.race([new Promise(requestAnimationFrame), halted]);
    }
  })();

  return () => {
    stopped = true;
    release();
  };
}
