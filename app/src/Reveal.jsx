import {useEffect, useRef, useState} from "react";
import {bakeSprites, closeSprites} from "./watercolorSprites.js";
import {startFacetReveal} from "./revealAnimation.js";
import {domainOf, makePalette} from "../../shared/watercolor.js";

/**
 * A portrait arriving.
 *
 * Baking happens here rather than in the caller because the sprites and the canvas have to live
 * and die together: they are ImageBitmaps, the browser will not collect them on its own, and
 * leaving them behind on every retake is how a kiosk runs out of video memory by the afternoon.
 * One effect owns both, and its cleanup closes them.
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
  const canvasRef = useRef(null);
  const [baking, setBaking] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !triangles?.length) return undefined;

    const abort = new AbortController();
    let stop = null;
    let sprites = null;
    setBaking(true);

    (async () => {
      try {
        // Device pixels per picture pixel, so the washes are as sharp as the screen allows and
        // no sharper. Clamped to 2 for the same reason the animator clamps: a 3x phone would be
        // baking and blending nine times the pixels for a difference nobody can see on paper.
        const css = canvas.clientWidth || canvas.parentElement?.getBoundingClientRect().width || width;
        const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
        const palette = makePalette(paletteDomain ?? domainOf(triangles));

        sprites = await bakeSprites(triangles, {scale: (css / width) * dpr, palette, signal: abort.signal});
        if (abort.signal.aborted) return;
        setBaking(false);

        stop = startFacetReveal(canvas, sprites, {
          width,
          height,
          loop,
          onComplete: () => onSettled?.(canvas),
        });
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
    <canvas
      ref={canvasRef}
      className="reveal"
      style={{aspectRatio: `${width} / ${height}`}}
      aria-label="A face drawn as geometric washes"
      data-baking={baking || undefined}
    />
  );
}
