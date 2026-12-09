import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {domainOf, watercolor} from "../../shared/watercolor.js";
import DownloadMark from "./DownloadMark.jsx";
import Reveal from "./Reveal.jsx";
import {cropPortrait} from "./revealAnimation.js";

/**
 * A finished portrait, with the controls every finished portrait has.
 *
 * Both places that show one — the screen after you take a photograph, and a saved
 * portrait's own page — were drifting: the same picture at a different distance from its
 * buttons, and only one of them offering a download. They share this instead, so the spacing
 * and the download cannot disagree, and each page adds only the buttons that are its own —
 * `lead` before the shared pair, `children` after.
 *
 * It owns the PNG because that file does not exist until the last piece lands: the canvas
 * is the whole window, so what leaves has to be cut out of it when the reveal completes. The SVG
 * owes the canvas nothing — it is painted straight from `pieces`.
 */
export default function PortraitView({
  pieces,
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

  // Settled here rather than left to each renderer's own fallback: the canvas and the SVG hand
  // their feature order to different functions, and a colour order derived twice is a colour
  // order that can disagree. Derived once, the file is the picture.
  const domain = useMemo(() => paletteDomain ?? domainOf(pieces ?? []), [paletteDomain, pieces]);

  // Each encode is stamped, because `toBlob` callbacks are unordered: press Replay twice and
  // the older picture's callback can land last and win. The stamp also decides which URL to
  // revoke, so the one being replaced is freed rather than the one just created.
  const latest = useRef(0);
  // A ref as well as state, because the unmount cleanup has to free whatever URL is current
  // without reading it back out of a setter.
  const url = useRef(null);
  useEffect(
    () => () => {
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = null;
    },
    [],
  );

  const onSettled = useCallback(({canvas, layout, dpr}) => {
    const mine = ++latest.current;
    const portrait = cropPortrait(canvas, layout, dpr);
    portrait.toBlob((blob) => {
      if (!blob || mine !== latest.current) return;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      setDownload(url.current);
    }, "image/png");
  }, []);

  // Built on the press, not held ready: a portrait serializes to tens of kilobytes, and keeping a
  // blob URL alive through every render for a button most visitors never touch is a leak paid for
  // nothing. Revoking straight after `click()` is safe — the download already holds its own
  // reference.
  const onSvg = useCallback(() => {
    const markup = new XMLSerializer().serializeToString(watercolor(pieces, {width, height, domain}));
    const href = URL.createObjectURL(new Blob([markup], {type: "image/svg+xml"}));
    const a = Object.assign(document.createElement("a"), {href, download: `${name}.svg`});
    a.click();
    URL.revokeObjectURL(href);
  }, [pieces, width, height, domain, name]);

  return (
    <>
      <div className="viewport viewport--art">
        <Reveal
          pieces={pieces}
          width={width}
          height={height}
          paletteDomain={domain}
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
        {/* The arrow carries "download" and the word carries the format: four buttons spelling
            it out twice made a row too long to read at a glance. The name is still said in full
            where it is not seen — the tooltip and the accessible name. */}
        <a
          className="btn btn--icon"
          href={download ?? undefined}
          download={`${name}.png`}
          aria-label="Download PNG"
          title="Download PNG"
          aria-disabled={download ? undefined : "true"}
          tabIndex={download ? undefined : -1}
        >
          <DownloadMark /> PNG
        </a>
        <button
          type="button"
          className="btn btn--icon"
          onClick={onSvg}
          aria-label="Download SVG"
          title="Download SVG"
        >
          <DownloadMark /> SVG
        </button>
        {children}
      </div>
    </>
  );
}
