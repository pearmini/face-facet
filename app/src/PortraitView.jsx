import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {domainOf, watercolor} from "../../shared/watercolor.js";
import DownloadMark from "./DownloadMark.jsx";
import Reveal from "./Reveal.jsx";
import ScanToSave from "./ScanToSave.jsx";
import {useShowMode} from "./hooks/useShowMode.js";
import {cropPortrait} from "./revealAnimation.js";

// `20261209-143207`, in local time, because the file lands in the person's own folder and a
// UTC name on an evening download reads as tomorrow.
const pad = (n) => String(n).padStart(2, "0");
function stampOf(d = new Date()) {
  const day = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  return `${day}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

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
  const {show} = useShowMode();

  // Settled here rather than left to each renderer's own fallback: the canvas and the SVG hand
  // their feature order to different functions, and a colour order derived twice is a colour
  // order that can disagree. Derived once, the file is the picture.
  // `Array.isArray` for the same reason `Watercolor.jsx` has it: on a saved portrait's page this
  // arrives straight out of a public jsonb column, and `orderOf` would throw on anything else.
  const domain = useMemo(
    () => (Array.isArray(paletteDomain) ? paletteDomain : domainOf(pieces ?? [])),
    [paletteDomain, pieces],
  );

  // Dated, so a second download is its own file rather than "face-facet (1).svg", and a folder
  // of them sorts into the order they were made. One stem for both formats, taken when the
  // portrait appears rather than when a button is pressed: the PNG and the SVG of one picture
  // are then the same name twice, and sit together wherever they land. A Replay is a different
  // arrangement of the face, so it earns a new one. The deps are cache keys rather than values
  // the stem reads, which is the one thing the rule cannot tell:
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stem = useMemo(() => `${name}-${stampOf()}`, [name, pieces, replayKey]);

  // Each encode is stamped, because `toBlob` callbacks are unordered: press Replay twice and
  // the older picture's callback can land last and win. The stamp also decides which URL to
  // revoke, so the one being replaced is freed rather than the one just created.
  const latest = useRef(0);
  // A ref as well as state, because the unmount cleanup has to free whatever URL is current
  // without reading it back out of a setter.
  const url = useRef(null);
  // The blob as well as its URL. Show mode has to hand the bytes to an upload, and reading them
  // back out of the object URL would be a fetch and a second copy of a picture already in hand.
  const blobRef = useRef(null);
  // The SVG's own, freed on the next press rather than straight after `click()`: Safari can
  // cancel a download whose URL is revoked in the same task that started it.
  const svgUrl = useRef(null);
  useEffect(
    () => () => {
      for (const ref of [url, svgUrl]) {
        if (ref.current) URL.revokeObjectURL(ref.current);
        ref.current = null;
      }
    },
    [],
  );

  // A replay is a different arrangement of the same face, and `stem` already knows that — it
  // takes a new timestamp. The file did not: the PNG link kept pointing at the old picture
  // under the new name, and in show mode the QR would have published that mismatch. Both are
  // dropped here and arrive again when the new reveal settles.
  const replay = useCallback(() => {
    latest.current += 1;
    blobRef.current = null;
    setDownload(null);
    setReplayKey((k) => k + 1);
  }, []);

  const onSettled = useCallback(({canvas, layout, dpr}) => {
    const mine = ++latest.current;
    const portrait = cropPortrait(canvas, layout, dpr);
    portrait.toBlob((blob) => {
      if (!blob || mine !== latest.current) return;
      if (url.current) URL.revokeObjectURL(url.current);
      blobRef.current = blob;
      url.current = URL.createObjectURL(blob);
      setDownload(url.current);
    }, "image/png");
  }, []);

  // Built on the press, not held ready: a portrait serializes to tens of kilobytes, and keeping a
  // blob URL alive through every render for a button most visitors never touch is a leak paid
  // for nothing.
  const onSvg = useCallback(() => {
    try {
      const markup = new XMLSerializer().serializeToString(watercolor(pieces, {width, height, domain}));
      if (svgUrl.current) URL.revokeObjectURL(svgUrl.current);
      svgUrl.current = URL.createObjectURL(new Blob([markup], {type: "image/svg+xml"}));
      const a = Object.assign(document.createElement("a"), {href: svgUrl.current, download: `${stem}.svg`});
      // In the document before the press: Firefox does not follow a click on a detached anchor.
      document.body.append(a);
      a.click();
      a.remove();
    } catch (error) {
      // The page has somewhere to put this; a button that quietly does nothing has not.
      onError?.(error);
    }
  }, [pieces, width, height, domain, stem, onError]);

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
        {/* Two downloads on your own machine; one QR code on somebody else's. A file saved from
            a kiosk lands on the host's laptop, which is the one computer in the room that does
            not want it.

            First in the row at a show, and the only dark button there. Somebody standing in
            front of this with a queue behind them came for their own picture, so the heaviest
            thing on screen should be the one that hands it to them — the gallery is what the
            room gets, and it waits its turn beside it. */}
        {show && <ScanToSave blobRef={blobRef} name={stem} />}
        {lead}
        {!show && (
          <>
            {/* Always here, waiting rather than arriving. The file is only ready once the last
                piece lands, so rendering it conditionally made the row grow by a button at
                exactly that moment and everything jumped sideways as the picture finished. */}
            {/* The arrow carries "download" and the word carries the format: four buttons
                spelling it out twice made a row too long to read at a glance. The name is still
                said in full where it is not seen — the tooltip and the accessible name. */}
            <a
              className="btn btn--icon"
              href={download ?? undefined}
              download={`${stem}.png`}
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
          </>
        )}
        {/* After the three that produce something — a card in the gallery, a file, a file —
            and before the way out. It used to sit second, between the gallery and the
            downloads, which split a group it is not part of: pressing it leaves you with
            exactly what you had. */}
        <button type="button" className="btn" onClick={replay}>
          Replay
        </button>
        {children}
      </div>
    </>
  );
}
