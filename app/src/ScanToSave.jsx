import {useCallback, useEffect, useRef, useState} from "react";
import Spinner from "./Spinner.jsx";
import {uploadPng} from "./lib/imageUpload.js";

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
  const [error, setError] = useState(null);
  const [qr, setQr] = useState(null);

  // Guards the async work the way App's epoch guards a capture: close the dialog mid-upload and
  // the response must not reopen it or paint into it.
  const run = useRef(0);
  // One press, one upload. Each press used to send another copy of the portrait, and every copy
  // is another unlisted public link alive for a day that nothing on screen ever points at —
  // more of the picture leaving the browser than the README promises for one press. Keyed by
  // `name`, which carries the timestamp, so a replayed portrait is a different picture and
  // uploads again as it should.
  const done = useRef({name: null, qr: null});
  const busy = useRef(false);

  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);

  const close = useCallback(() => {
    run.current += 1;
    setOpen(false);
    setQr(null);
    setError(null);
  }, []);

  const scan = useCallback(async () => {
    // A second press while the first is still in the air would upload the same picture twice.
    if (busy.current) return;

    // Already sent, and the code is still the right one for what is on screen.
    if (done.current.name === name && done.current.qr) {
      setError(null);
      setQr(done.current.qr);
      setOpen(true);
      return;
    }

    const blob = blobRef.current;
    const mine = ++run.current;
    setQr(null);
    setError(null);
    setOpen(true);

    if (!blob) {
      setError("The picture is not finished yet. Give it a moment and try again.");
      return;
    }

    busy.current = true;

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
      done.current = {name, qr: code};
      if (mine !== run.current) return;
      setQr(code);
    } catch (e) {
      if (mine !== run.current) return;
      // Into the dialog, not a closed one: somebody standing at a kiosk needs to be told to try
      // again, and a dialog that vanished would read as the button not working.
      setError(e.message);
    } finally {
      busy.current = false;
    }
  }, [blobRef, name]);

  return (
    <>
      <button type="button" className="btn btn--dark" onClick={scan}>
        Scan to save
      </button>

      <dialog
        ref={dialogRef}
        className="dialog dialog--scan"
        onClose={close}
        onClick={(event) => event.target === dialogRef.current && close()}
      >
        <div className="dialog__body">
          {/* The whole instruction, as the heading. Under it sat a sentence that said the same
              thing again in smaller type; a dialog with one picture in it does not need a title
              and a caption. */}
          <h2 className="dialog__title dialog__title--plain">Scan to open your portrait, press and hold it to save.</h2>

          {!qr && !error && <Spinner label="Putting your portrait somewhere you can reach it" />}

          {qr && <img className="scan__code" src={qr} alt="QR code linking to your portrait" />}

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
