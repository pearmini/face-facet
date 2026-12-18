import {useCallback, useEffect, useRef, useState} from "react";
import Spinner from "./Spinner.jsx";
import {LINK_LIFETIME, uploadPng} from "./lib/imageUpload.js";

/**
 * How somebody takes the picture home from a machine that is not theirs.
 *
 * At a show the download buttons save a file onto the host's laptop, which is the one computer
 * in the room that does not want it. This puts the PNG somewhere public for a day and draws the
 * address as a QR code, so a phone can take it off the screen.
 *
 * Nothing is sent until this button is pressed. An upload on every finished portrait would send
 * the pictures of everybody who merely walked past.
 */
export default function ScanToSave({blobRef, name}) {
  const dialogRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(null);
  const [qr, setQr] = useState(null);

  // Guards the async work the way App's epoch guards a capture: close the dialog mid-upload and
  // the response must not reopen it or paint into it.
  const run = useRef(0);

  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);

  const close = useCallback(() => {
    run.current += 1;
    setOpen(false);
    setUrl(null);
    setQr(null);
    setError(null);
  }, []);

  const scan = useCallback(async () => {
    const blob = blobRef.current;
    const mine = ++run.current;
    setUrl(null);
    setQr(null);
    setError(null);
    setOpen(true);

    if (!blob) {
      setError("The picture is not finished yet. Give it a moment and try again.");
      return;
    }

    try {
      // Loaded here rather than imported at the top: a QR encoder is dead weight in the chunk
      // every ordinary visitor downloads, and this button only exists in show mode.
      const [{default: QRCode}, href] = await Promise.all([import("qrcode"), uploadPng(blob, name)]);
      if (mine !== run.current) return;
      const code = await QRCode.toDataURL(href, {
        margin: 2,
        width: 240,
        // The ink, and white rather than the page's paper: a phone reading a screen across a
        // room needs the contrast more than the dialog needs the two to match.
        color: {dark: "#141414", light: "#ffffff"},
      });
      if (mine !== run.current) return;
      setUrl(href);
      setQr(code);
    } catch (e) {
      if (mine !== run.current) return;
      // Into the dialog, not a closed one: somebody standing at a kiosk needs to be told to try
      // again, and a dialog that vanished would read as the button not working.
      setError(e.message);
    }
  }, [blobRef, name]);

  return (
    <>
      <button type="button" className="btn btn--icon" onClick={scan}>
        Scan to save
      </button>

      <dialog
        ref={dialogRef}
        className="dialog"
        onClose={close}
        onClick={(event) => event.target === dialogRef.current && close()}
      >
        <div className="dialog__body">
          <h2 className="dialog__title">Scan to save your portrait</h2>

          {!qr && !error && <Spinner label="Putting your portrait somewhere you can reach it" />}

          {qr && (
            <>
              <img className="scan__code" src={qr} alt="QR code linking to your portrait" />
              <p className="hint">
                Point your phone at the code to open the picture, then press and hold it to save. The link works for{" "}
                {LINK_LIFETIME}, then the image is deleted.
              </p>
              {/* For the phone whose camera will not read a screen. */}
              <a className="linkish" href={url} target="_blank" rel="noopener noreferrer">
                Open the image
              </a>
            </>
          )}

          {error && <p className="hint">{error}</p>}

          <div className="actions">
            <button type="button" className="btn" onClick={close}>
              Done
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
