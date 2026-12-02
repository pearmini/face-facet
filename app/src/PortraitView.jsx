import {useCallback, useEffect, useState} from "react";
import Reveal from "./Reveal.jsx";
import {cropPortrait} from "./revealAnimation.js";

/**
 * A finished portrait, with the two controls every finished portrait has.
 *
 * Both places that show one — the screen after you take a photograph, and an archived
 * portrait's own page — were drifting: the same picture at a different distance from its
 * buttons, and only one of them offering a download. They share this instead, so the spacing
 * and the download cannot disagree, and each page adds only the buttons that are its own —
 * `lead` before the shared pair, `children` after.
 *
 * It owns the download because the file does not exist until the last piece lands: the canvas
 * is the whole window, so what leaves has to be cut out of it when the reveal completes.
 */
export default function PortraitView({
  triangles,
  width,
  height,
  paletteDomain,
  name = "face-facet",
  lead,
  children,
  onError,
}) {
  const [replayKey, setReplayKey] = useState(0);
  const [download, setDownload] = useState(null);

  // The object URL outlives the component unless it is handed back.
  useEffect(() => () => download && URL.revokeObjectURL(download), [download]);

  const onSettled = useCallback(({canvas, layout, dpr}) => {
    const portrait = cropPortrait(canvas, layout, dpr);
    setDownload((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    portrait.toBlob((blob) => blob && setDownload(URL.createObjectURL(blob)), "image/png");
  }, []);

  return (
    <>
      <div className="viewport viewport--art">
        <Reveal
          triangles={triangles}
          width={width}
          height={height}
          paletteDomain={paletteDomain}
          replayKey={replayKey}
          onSettled={onSettled}
          onError={onError}
        />
      </div>
      <div className="actions actions--portrait">
        {lead}
        <button type="button" className="btn" onClick={() => setReplayKey((k) => k + 1)}>
          Replay
        </button>
        {/* Always here, waiting rather than arriving. The file is only ready once the last
            piece lands, so rendering it conditionally made the row grow by a button at exactly
            that moment and everything jumped sideways as the picture finished. */}
        <a
          className="btn"
          href={download ?? undefined}
          download={`${name}.png`}
          aria-disabled={download ? undefined : "true"}
          tabIndex={download ? undefined : -1}
        >
          Download
        </a>
        {children}
      </div>
    </>
  );
}
