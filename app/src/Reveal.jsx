import {useCallback, useEffect, useRef, useState} from "react";
import {bakeSprites, closeSprites} from "./watercolorSprites.js";
import {startFacetReveal} from "./revealAnimation.js";
import {domainOf, makePalette} from "../../shared/watercolor.js";

/**
 * A portrait arriving.
 *
 * Two elements, which is the whole trick. The slot is an ordinary empty box in the layout: it
 * reserves the portrait's space so the tagline and buttons sit where they should, and nothing
 * is ever drawn into it. The canvas is fixed to the window, lying under the page, and each
 * frame it asks the slot where it ended up and draws the picture there.
 *
 * Done this way because a canvas the size of the picture has an edge, and a piece crossing an
 * edge appears rather than arrives. Giving that canvas a margin only moves the edge further
 * out. A canvas the size of the window has no edge inside the window at all, so pieces come
 * from genuinely off-screen and the only thing that brings them into view is the fade.
 *
 * Baking lives here too, because the sprites and the canvas have to die together: they are
 * ImageBitmaps, the browser will not collect them on its own, and leaving them behind on every
 * retake is how a kiosk runs out of video memory by the afternoon.
 *
 * `replayKey` is the replay button: change it and the effect runs again from the top.
 */
export default function Reveal({
  triangles,
  width,
  height,
  paletteDomain,
  replayKey = 0,
  loop = false,
  onSettled,
  onError,
}) {
  const slotRef = useRef(null);
  const canvasRef = useRef(null);
  const [baking, setBaking] = useState(true);

  // Read every frame, so dragging a window edge or turning a phone is handled by the next frame
  // rather than by a listener and a re-plan.
  const layout = useCallback(() => {
    const slot = slotRef.current;
    const box = slot ? slot.getBoundingClientRect() : {left: 0, top: 0, width, height};
    return {
      stage: {w: window.innerWidth, h: window.innerHeight},
      portrait: {x: box.left, y: box.top, w: box.width, h: box.height},
    };
  }, [width, height]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const slot = slotRef.current;
    if (!canvas || !slot || !triangles?.length) return undefined;

    const abort = new AbortController();
    let stop = null;
    let sprites = null;
    setBaking(true);

    (async () => {
      try {
        // Per PICTURE pixel: the sprites are only ever drawn at the portrait's size, however
        // large the canvas around them happens to be.
        const slotWidth = slot.getBoundingClientRect().width || width;
        const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
        const palette = makePalette(paletteDomain ?? domainOf(triangles));

        sprites = await bakeSprites(triangles, {scale: (slotWidth / width) * dpr, palette, signal: abort.signal});
        if (abort.signal.aborted) return;
        setBaking(false);

        stop = startFacetReveal(canvas, sprites, {width, height, loop, layout, onComplete: onSettled});
      } catch (error) {
        if (error?.name !== "AbortError") onError?.(error);
      }
    })();

    return () => {
      abort.abort();
      stop?.();
      closeSprites(sprites);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triangles, width, height, paletteDomain, replayKey, loop]);

  return (
    <>
      <canvas ref={canvasRef} className="reveal-layer" aria-hidden="true" />
      <div
        ref={slotRef}
        className="reveal-slot"
        // Width capped by a HEIGHT budget as well as by the container, using the picture's own
        // aspect — which only this knows, since it comes from the photograph. CSS cannot do it
        // alone: `max-height` clamps a box without feeding back into its width, so it beats
        // `aspect-ratio` and squashes the picture instead of shrinking it. Multiplying the
        // budget by the aspect gives the width that makes the height come out right, so a tall
        // portrait narrows rather than growing down into the buttons.
        style={{
          aspectRatio: `${width} / ${height}`,
          width: `min(100%, calc(var(--slot-max-h, 100vh) * ${(width / height).toFixed(4)}))`,
        }}
        role="img"
        aria-label="A face drawn as geometric washes"
        data-baking={baking || undefined}
      />
    </>
  );
}
