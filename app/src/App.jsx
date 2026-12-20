import {useCallback, useEffect, useRef, useState} from "react";
import {Link} from "react-router-dom";
import {facePieces, traceFace, warmUp} from "face-facet";
import Bar from "./Bar.jsx";
import LiveView from "./LiveView.jsx";
import PortraitView from "./PortraitView.jsx";
import Reveal from "./Reveal.jsx";
import Spinner from "./Spinner.jsx";
import demo from "./demo.json";
import {VIDEO_CONSTRAINTS, captureFromFile, captureFromVideo, describeCameraError} from "./capture.js";
import {toRecord, validateRecord} from "./lib/record.js";
import {addFacet} from "./lib/galleryApi.js";
import {SHOW_TAG} from "./lib/show.js";
import {NOTE_LIMIT, addReport} from "./lib/reportsApi.js";
import {isGalleryConfigured} from "./lib/supabase.js";
import {useIdleReset} from "./hooks/useIdleReset.js";
import {useShowMode} from "./hooks/useShowMode.js";
import {useWakeLock} from "./hooks/useWakeLock.js";
import "./App.css";

// What a button looks like while it is writing to the server. Written once because there are
// two of them — "Add to gallery" and the report's "Send" — and a wait that is spelled twice is
// a wait where only one of them gets fixed.
//
// The arc goes OVER the label rather than next to it: beside it, the button grows by the width
// of a spinner at the moment somebody is most likely to press again, and the row of buttons
// under the portrait shifts out from under their finger.
function Waiting({busy, label, children}) {
  return (
    <>
      <span className={`btn__label${busy ? " btn__label--waiting" : ""}`}>{children}</span>
      {busy && <Spinner className="spinner--inline" label={label} />}
    </>
  );
}

/** @typedef {"idle" | "preview" | "live" | "working" | "result"} Phase */

export default function App() {
  const [phase, setPhase] = useState(/** @type {Phase} */ ("idle"));
  const [notice, setNotice] = useState(null);
  const [result, setResult] = useState(null);
  const [saved, setSaved] = useState(null);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState("");
  // WHICH write is in flight, not merely that one is. While this was a boolean the two
  // buttons shared it, so sending a report set the gallery button behind the open dialog
  // waiting too — invisible when it was only a grey, and an arc turning behind a modal for no
  // reason now that the state is drawn.
  const [busy, setBusy] = useState(null);

  const reportRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  // Bumped whenever the user leaves, so a pipeline still running cannot commit its result into
  // a screen that has moved on. Checked after every await. Straight from bio-glyph, where it
  // was the fix for exactly this.
  const epoch = useRef(0);
  // The preview effect reads the stream from a ref, which does not retrigger it; this does.
  const [session, setSession] = useState(0);

  const gallery = isGalleryConfigured();
  const {show, to} = useShowMode();

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const clearResult = useCallback(() => {
    setResult(null);
    setSaved(null);
    setNote("");
    setReporting(false);
  }, []);

  const goHome = useCallback(() => {
    epoch.current += 1;
    stopStream();
    clearResult();
    setNotice(null);
    setPhase("idle");
  }, [stopStream, clearResult]);

  // Not while working: a run takes seconds and interrupting it leaves somebody staring at a
  // reset they did not ask for, having waited for nothing. Not while live either, and for the
  // opposite reason: standing still in front of it IS using it, so the timer would walk an
  // audience home mid-pose.
  useIdleReset(goHome, {enabled: phase === "result" || phase === "preview"});
  useWakeLock(phase === "preview" || phase === "live" || phase === "working");

  useEffect(() => () => stopStream(), [stopStream]);

  // One source of truth: `reporting` drives the element, rather than the element keeping its
  // own idea of whether it is open.
  useEffect(() => {
    const dialog = reportRef.current;
    if (!dialog) return;
    if (reporting && !dialog.open) dialog.showModal();
    if (!reporting && dialog.open) dialog.close();
  }, [reporting]);

  // Warm-up on the first gesture, never on load. The models are tens of megabytes and somebody
  // who opens the page and reads it should not pay for them. Started alongside the camera, so
  // the download overlaps the time it takes to point it at a face.
  const warmed = useRef(false);
  const warm = useCallback(() => {
    if (warmed.current) return;
    warmed.current = true;
    warmUp().catch(() => {
      // Reported properly when the run itself fails. A warm-up that did not work only costs
      // speed, because the loaders drop a rejected promise rather than memoizing it, so the
      // attempt is made again when a picture is actually taken.
    });
  }, []);

  // Two screens want the camera and they want it on identical terms, so the permission flow,
  // the warm-up and the stale-prompt guard are written once and the phase is the argument.
  const openCamera = useCallback(
    async (next) => {
      warm();
      setNotice(null);
      const mine = epoch.current;
      try {
        const stream = await navigator.mediaDevices.getUserMedia(VIDEO_CONSTRAINTS);
        // The permission prompt can outlive the screen that raised it. `stopStream` already ran
        // on the way out, while this was still null, so storing the stream now would leave the
        // camera light on with nothing left to turn it off.
        if (mine !== epoch.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        // Two buttons open the camera now, and neither goes dead while the prompt is up. A
        // second press would otherwise overwrite this ref and orphan the first stream, leaving
        // the light on with nothing left holding a reference to turn it off.
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = stream;
        setSession((n) => n + 1);
        setPhase(next);
      } catch (error) {
        if (mine !== epoch.current) return;
        setNotice(describeCameraError(error));
        setPhase("idle");
      }
    },
    [warm],
  );

  // Wrapped rather than passed as handlers, because an onClick hands its event to the first
  // argument and the phase would arrive as a PointerEvent.
  const startCamera = useCallback(() => openCamera("preview"), [openCamera]);
  const startLive = useCallback(() => openCamera("live"), [openCamera]);

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if ((phase !== "preview" && phase !== "live") || !video || !stream) return;
    video.srcObject = stream;
    void video.play();
  }, [phase, session]);

  // The picture that was on screen when the button went down, straight into the result screen:
  // everything after this point — Replay, both downloads, the gallery — is the still path's,
  // unchanged. `outlines` rides along because a gallery row is replayed from it, never from
  // the pieces, and `paletteDomain` because the live loop grew an order over many frames that
  // this one frame cannot be asked to reproduce on its own.
  const keepLive = useCallback(
    (frame) => {
      epoch.current += 1;
      stopStream();
      setResult({
        width: frame.width,
        height: frame.height,
        pieces: frame.pieces,
        outlines: frame.outlines,
        paletteDomain: frame.paletteDomain,
        options: {},
      });
      setPhase("result");
    },
    [stopStream],
  );

  // The generation is sampled by the CALLER, before it starts decoding, and handed in. Sampling
  // it here meant `goHome` during a decode bumped the epoch and `run` then read the new value,
  // so the portrait committed anyway; and two captures in flight both looked current, letting
  // the slower photograph replace the one chosen after it.
  const run = useCallback(async (canvas, mine) => {
    setPhase("working");
    setNotice(null);
    try {
      const traced = await traceFace(canvas);
      if (mine !== epoch.current) return;
      if (!traced.outlines) {
        setNotice("No face found. Try more light, or a photo with the face a little larger.");
        setPhase(streamRef.current ? "preview" : "idle");
        return;
      }
      // Nothing of the models is kept: `traced.debug` holds the raw masks and is left where it
      // is, and the camera frame on the canvas is overwritten by the next capture.
      const {pieces} = facePieces(traced.outlines, {});
      setResult({
        width: traced.width,
        height: traced.height,
        pieces,
        outlines: traced.outlines,
        options: {},
      });
      setPhase("result");
    } catch (error) {
      if (mine !== epoch.current) return;
      setNotice(`That did not work: ${error.message}`);
      setPhase(streamRef.current ? "preview" : "idle");
    }
  }, []);

  const shoot = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const mine = ++epoch.current;
    try {
      const {canvas} = captureFromVideo(video);
      // The stream stops the instant the frame is taken, so the camera light goes out while the
      // picture is being worked out rather than staying on for another six seconds.
      stopStream();
      void run(canvas, mine);
    } catch (error) {
      setNotice(error.message);
    }
  }, [run, stopStream]);

  const takeFile = useCallback(
    async (file) => {
      if (!file) return;
      warm();
      const mine = ++epoch.current;
      stopStream();
      clearResult();
      try {
        const {canvas} = await captureFromFile(file);
        if (mine !== epoch.current) return;
        void run(canvas, mine);
      } catch (error) {
        if (mine !== epoch.current) return;
        setNotice(error.message);
        setPhase("idle");
      }
    },
    [run, stopStream, clearResult, warm],
  );

  // Drop and paste, both of which people try before they look for a button.
  useEffect(() => {
    const onDrop = (event) => {
      const file = event.dataTransfer?.files?.[0];
      if (!file) return;
      event.preventDefault();
      void takeFile(file);
    };
    const onDragOver = (event) => event.preventDefault();
    const onPaste = (event) => {
      const file = [...(event.clipboardData?.files ?? [])][0];
      if (file) void takeFile(file);
    };
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("paste", onPaste);
    };
  }, [takeFile]);

  // The canvas is the window, so what it holds is a small picture in a great deal of paper.
  const share = useCallback(async () => {
    if (!result) return;
    setBusy("share");
    try {
      const record = toRecord(result);
      const bad = validateRecord(record);
      if (bad) throw new Error(bad);
      // Tagged where it was made. The gallery keeps the show's portraits in a section of their
      // own, so an evening in a room stays legible as one afterwards instead of dissolving into
      // the stream of everything.
      const id = await addFacet(record, {showTag: show ? SHOW_TAG : null});
      setSaved(id);
    } catch (error) {
      setNotice(`Could not add it: ${error.message}`);
    } finally {
      setBusy(null);
    }
  }, [result, show]);

  const report = useCallback(async () => {
    if (!result) return;
    setBusy("report");
    try {
      await addReport(toRecord(result), note);
      setReporting(false);
      setNotice("Thank you — the shape data is on its way.");
    } catch (error) {
      setNotice(`Could not send it: ${error.message}`);
    } finally {
      setBusy(null);
    }
  }, [result, note]);

  // Named rather than written where they are used, because a show drops one of them and a row
  // that repeats the bodies is a row where only one copy gets fixed. Same pattern as the
  // gallery's two sections.
  const still = (
    <span className="hinted" key="still">
      {/* Second in both rows, and in both it has to say which of the two it is. At a
          show that is "Photo" — short enough to take in sideways, and it names the one
          way it differs from the button beside it. On the ordinary site there is room
          to say "Take a portrait", which also puts it in step with "Upload a portrait"
          next to it: the same thing arriving two ways. */}
      <button type="button" className="btn" aria-describedby="camera-hint" onClick={startCamera}>
        {show ? "Photo" : "Take a portrait"}
      </button>
      {/* Second, after the tip that already said the camera stays here — so this one
          spends its words on the difference instead of repeating it. */}
      <span id="camera-hint" className="hinted__tip" role="tooltip">
        The same camera, one frame instead of a stream. The photograph is not uploaded or stored.
      </span>
    </span>
  );
  const upload = (
    /* Not at a show. It opens the host laptop's file picker in front of a queue of
       strangers, which shows them a folder that is none of their business and offers
       them nothing they could have brought with them. Last of the three, because it
       is the one path that needs a file you brought. */
    <span className="hinted" key="upload">
      <label className="btn" aria-describedby="upload-hint">
        Upload a portrait
        <input type="file" accept="image/*" hidden onChange={(event) => takeFile(event.target.files?.[0])} />
      </label>
      {/* This one earns its place more than the others: the button says "Upload",
          which is a word that means sending a file somewhere, and here it does not.
          It no longer opens "Nothing is uploaded", because the two tips before it
          end on that phrase and a third would read as boilerplate rather than as an
          answer to the word on this particular button. */}
      <span id="upload-hint" className="hinted__tip" role="tooltip">
        No file is sent anywhere. The photo is read in this browser and never leaves it.
      </span>
    </span>
  );
  const live = (
    <span className="hinted" key="live">
      {/* First and dark everywhere, and called "Start" everywhere. It is the thing to
          press without thinking: live asks nothing of you — stand there and the drawing
          follows you — while the still path wants a face framed in a square and a
          deliberate shutter. That was decided for a show, with a queue behind you, but
          it is no less true alone at a desk, and the first button on a page about faces
          should be the one that starts drawing yours. "Go live" named a mode; "Start"
          asks nobody to know what the modes are. */}
      <button type="button" className="btn btn--dark" aria-describedby="live-hint" onClick={startLive}>
        Start
      </button>
      {/* First in the row, so first to be read, so it carries the whole claim. It used to
          say "the same thing, over and over", which only parses once you have read the
          still button's tip — fine when live came last, nonsense now that it comes
          first. Nothing above it to lean on, so it leans on nothing. */}
      <span id="live-hint" className="hinted__tip" role="tooltip">
        Your camera never leaves this browser. Each frame is drawn and thrown away, and nothing is uploaded or stored.
      </span>
    </span>
  );

  return (
    <div className="app">
      <Bar
        onHome={goHome}
        right={
          <>
            <Link className="bar__link" to={to("/gallery")}>
              Gallery
            </Link>
            <Link className="bar__link" to={to("/about")}>
              About
            </Link>
          </>
        }
      />

      <main className={`stage stage--${phase}`}>
        {phase === "idle" && (
          <div className="panel">
            {/* A real portrait, replayed from committed geometry and looping. Somebody arriving
                should see what this makes before deciding whether to point a camera at
                themselves, and saying it in a sentence is weaker than showing it. It needs no
                models, so it is already drawing while those download in the background. */}
            <h1 className="sr-only">Face Facet</h1>
            <div className="hero">
              <Reveal
                pieces={demo.pieces}
                width={demo.width}
                height={demo.height}
                paletteDomain={demo.paletteDomain}
                loop
              />
            </div>
            <p className="lede">Turn a portrait into shapes, reveal hidden simplicity!</p>
            {/* Same order either way now — a show just leaves the file picker out. */}
            <div className="actions">{show ? [live, still] : [live, still, upload]}</div>
          </div>
        )}

        {phase === "preview" && (
          <div className="panel">
            <div className="slot viewport">
              <video ref={videoRef} className="viewport__video" playsInline muted autoPlay />
            </div>
            {/* The box is a centre crop of a wider camera, so what the lens sees and what gets
                taken are not the same rectangle. Nothing on screen said so, and a face arranged
                against the edge of the video came out cut. */}
            <p className="hint">Put your face in the square.</p>
            <div className="actions">
              <button type="button" className="btn btn--dark" onClick={shoot}>
                Take it
              </button>
              <button type="button" className="btn" onClick={goHome}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {phase === "live" && <LiveView videoRef={videoRef} onKeep={keepLive} onBack={goHome} />}

        {phase === "working" && (
          <div className="panel">
            {/* One spinner, and nothing else. There is no honest progress to show: the
                segmenter is a single call that returns when it returns, and the bar that used
                to be here was a guess dressed up as a measurement. */}
            <div className="slot viewport viewport--waiting">
              <Spinner />
            </div>
          </div>
        )}

        {phase === "result" && result && (
          <div className="panel">
            <PortraitView
              pieces={result.pieces}
              width={result.width}
              height={result.height}
              paletteDomain={result.paletteDomain}
              onError={(error) => setNotice(error.message)}
              lead={
                gallery &&
                (saved ? (
                  /* To the gallery pointing at the new card, not to the portrait's own page.
                     Its own page is the picture you are already looking at, full size, so
                     "see it" led back to where you stood. What somebody wants to see after
                     adding one is that it is in there, among the others.

                     The fragment names the card. GalleryPage does the scrolling and the
                     ringing itself rather than leaving either to the browser — the card does
                     not exist when the fragment is navigated to, and the comments there say
                     what that breaks. */
                  <Link className={`btn${show ? "" : " btn--dark"}`} to={to(`/gallery#facet-${saved}`)}>
                    Added — see it
                  </Link>
                ) : (
                  <span className="hinted">
                    {/* Plain at a show, where "Scan to save" is the dark one: the visitor's own
                        picture outranks the wall, and two black buttons in a row of four is a
                        row with no first thing in it. */}
                    <button
                      type="button"
                      className={`btn${show ? "" : " btn--dark"}${busy === "share" ? " btn--busy" : ""}`}
                      disabled={busy === "share"}
                      aria-describedby="gallery-hint"
                      onClick={share}
                    >
                      <Waiting busy={busy === "share"} label="Adding it to the gallery">
                        Add to gallery
                      </Waiting>
                    </button>
                    <span id="gallery-hint" className="hinted__tip" role="tooltip">
                      Only the drawing is stored, never your photograph. You can remove it at any time.
                    </span>
                  </span>
                ))
              }
            >
              {/* Named for what it does, not which way it points. It clears the portrait and
                  returns to the invitation, which is "make another" — and at a show that is
                  also how the person in front hands the screen to the person behind them. */}
              <button type="button" className="btn" onClick={goHome}>
                Make another
              </button>
            </PortraitView>

            {/* Hidden at a show: it is a line to the author, not to the audience, and it opens
                a text box a room full of strangers can type anything into. */}
            {gallery && !show && (
              <button type="button" className="linkish" onClick={() => setReporting(true)}>
                Looks off?
              </button>
            )}

            {/* In a dialog rather than unfolded under the buttons. Inline, it pushed an
                explanation, a text box and two more buttons into the same column as the
                picture and the four controls already there, and the screen went tight enough
                that the last row fell off the bottom. A dialog leaves the page where it was,
                and the native element brings a backdrop, focus trapping and Escape with it. */}
            {!show && (
              <dialog
                ref={reportRef}
                className="dialog"
                onClose={() => setReporting(false)}
                onClick={(event) => event.target === reportRef.current && setReporting(false)}
              >
                <div className="dialog__body">
                  <h2 className="dialog__title">Looks off?</h2>
                  <p className="hint">
                    Sends the shape data — the outlines, not your photo — so this can be reproduced and fixed. Nothing
                    identifies you or this device.
                  </p>
                  <textarea
                    className="report__note"
                    maxLength={NOTE_LIMIT}
                    placeholder="What looks wrong? (optional)"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                  <div className="actions">
                    <button
                      type="button"
                      className={`btn btn--dark${busy === "report" ? " btn--busy" : ""}`}
                      disabled={busy === "report"}
                      onClick={report}
                    >
                      <Waiting busy={busy === "report"} label="Sending it">
                        Send
                      </Waiting>
                    </button>
                    <button type="button" className="btn" onClick={() => setReporting(false)}>
                      Never mind
                    </button>
                  </div>
                </div>
              </dialog>
            )}
          </div>
        )}

        {notice && (
          /* Dismissible, because nothing else was going to dismiss it. A notice only cleared
             when the next thing happened to set one, so a thank-you for a report sat on the
             screen until you left the page. Errors stay until they are read and closed, which
             is right; the success ones just needed a way out. */
          <div className="notice" role="alert">
            <span>{notice}</span>
            <button type="button" className="notice__close" onClick={() => setNotice(null)} aria-label="Dismiss">
              ×
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
