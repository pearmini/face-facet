import {useCallback, useEffect, useRef, useState} from "react";
import {Link} from "react-router-dom";
import {facet, warmUp} from "face-facet";
import Reveal from "./Reveal.jsx";
import Spinner from "./Spinner.jsx";
import demo from "./demo.json";
import {VIDEO_CONSTRAINTS, captureFromFile, captureFromVideo, describeCameraError} from "./capture.js";
import {cropPortrait} from "./revealAnimation.js";
import {toRecord, toThumbnail, validateRecord} from "./lib/record.js";
import {addFacet} from "./lib/facetsApi.js";
import {NOTE_LIMIT, addReport} from "./lib/reportsApi.js";
import {isArchiveConfigured} from "./lib/supabase.js";
import {useIdleReset} from "./hooks/useIdleReset.js";
import {useWakeLock} from "./hooks/useWakeLock.js";
import "./App.css";

/** @typedef {"idle" | "preview" | "working" | "result"} Phase */

export default function App() {
  const [phase, setPhase] = useState(/** @type {Phase} */ ("idle"));
  const [notice, setNotice] = useState(null);
  const [result, setResult] = useState(null);
  const [download, setDownload] = useState(null);
  const [replayKey, setReplayKey] = useState(0);
  const [saved, setSaved] = useState(null);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const settledCanvas = useRef(null);
  // Bumped whenever the user leaves, so a pipeline still running cannot commit its result into
  // a screen that has moved on. Checked after every await. Straight from bio-glyph, where it
  // was the fix for exactly this.
  const epoch = useRef(0);
  // The preview effect reads the stream from a ref, which does not retrigger it; this does.
  const [session, setSession] = useState(0);

  const archive = isArchiveConfigured();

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
    settledCanvas.current = null;
  }, []);

  const goHome = useCallback(() => {
    epoch.current += 1;
    stopStream();
    clearResult();
    setNotice(null);
    setPhase("idle");
  }, [stopStream, clearResult]);

  // Not while working: a run takes seconds and interrupting it leaves somebody staring at a
  // reset they did not ask for, having waited for nothing.
  useIdleReset(goHome, {enabled: phase === "result" || phase === "preview"});
  useWakeLock(phase === "preview" || phase === "working");

  useEffect(() => () => stopStream(), [stopStream]);

  // Warm-up on the first gesture, never on load. The models are tens of megabytes and somebody
  // who opens the page and reads it should not pay for them. Started alongside the camera, so
  // the download overlaps the time it takes to point it at a face.
  const warmed = useRef(false);
  const warm = useCallback(() => {
    if (warmed.current) return;
    warmed.current = true;
    warmUp().catch(() => {
      // Reported properly when the run itself fails; a warm-up that quietly did not work just
      // means the first portrait is slower.
    });
  }, []);

  const startCamera = useCallback(async () => {
    warm();
    setNotice(null);
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia(VIDEO_CONSTRAINTS);
      setSession((n) => n + 1);
      setPhase("preview");
    } catch (error) {
      setNotice(describeCameraError(error));
      setPhase("idle");
    }
  }, [warm]);

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (phase !== "preview" || !video || !stream) return;
    video.srcObject = stream;
    void video.play();
  }, [phase, session]);

  const run = useCallback(async (canvas) => {
    const mine = epoch.current;
    setPhase("working");
    setNotice(null);
    try {
      const out = await facet(canvas, {});
      if (mine !== epoch.current) return;
      if (!out.outlines) {
        setNotice("No face found. Try more light, or a photo with the face a little larger.");
        setPhase(streamRef.current ? "preview" : "idle");
        return;
      }
      // `segmentation` is megabytes of raw masks and nothing downstream wants it.
      setResult({
        width: out.width,
        height: out.height,
        triangles: out.triangles,
        outlines: out.outlines,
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
    try {
      const {canvas} = captureFromVideo(video);
      // The stream stops the instant the frame is taken, so the camera light goes out while the
      // picture is being worked out rather than staying on for another six seconds.
      stopStream();
      void run(canvas);
    } catch (error) {
      setNotice(error.message);
    }
  }, [run, stopStream]);

  const takeFile = useCallback(
    async (file) => {
      if (!file) return;
      warm();
      stopStream();
      clearResult();
      try {
        const {canvas} = await captureFromFile(file);
        void run(canvas);
      } catch (error) {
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
  // Anything that leaves — the download, the archive thumbnail — wants the picture cut out of it.
  const onSettled = useCallback(({canvas, layout, dpr}) => {
    const portrait = cropPortrait(canvas, layout, dpr);
    settledCanvas.current = portrait;
    setDownload((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    portrait.toBlob((blob) => blob && setDownload(URL.createObjectURL(blob)), "image/png");
  }, []);

  const share = useCallback(async () => {
    if (!result) return;
    setBusy(true);
    try {
      const record = toRecord(result);
      const bad = validateRecord(record);
      if (bad) throw new Error(bad);
      const thumb = settledCanvas.current ? await toThumbnail(settledCanvas.current) : null;
      const id = await addFacet(record, thumb);
      setSaved(id);
    } catch (error) {
      setNotice(`Could not add it: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }, [result]);

  const report = useCallback(async () => {
    if (!result) return;
    setBusy(true);
    try {
      await addReport(toRecord(result), note);
      setReporting(false);
      setNotice("Thank you — the shape data is on its way.");
    } catch (error) {
      setNotice(`Could not send it: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }, [result, note]);

  return (
    <div className="app">
      <header className="bar">
        <button type="button" className="wordmark" onClick={goHome}>
          Face Facet
        </button>
        {archive && (
          <Link className="bar__link" to="/archive">
            Archive
          </Link>
        )}
      </header>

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
                triangles={demo.pieces}
                width={demo.width}
                height={demo.height}
                paletteDomain={demo.paletteDomain}
                loop
              />
            </div>
            <p className="lede">Turn a portrait into shapes, reveal a personality.</p>
            <div className="actions">
              <button type="button" className="btn btn--dark" onClick={startCamera}>
                Start camera
              </button>
              <label className="btn">
                Upload a portrait
                <input type="file" accept="image/*" hidden onChange={(event) => takeFile(event.target.files?.[0])} />
              </label>
            </div>
          </div>
        )}

        {phase === "preview" && (
          <div className="panel">
            <div className="viewport">
              <video ref={videoRef} className="viewport__video" playsInline muted autoPlay />
            </div>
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

        {phase === "working" && (
          <div className="panel">
            {/* One spinner, and nothing else. There is no honest progress to show: the
                segmenter is a single call that returns when it returns, and the bar that used
                to be here was a guess dressed up as a measurement. */}
            <div className="viewport viewport--waiting">
              <Spinner />
            </div>
          </div>
        )}

        {phase === "result" && result && (
          <div className="panel">
            <div className="viewport viewport--art">
              <Reveal
                triangles={result.triangles}
                width={result.width}
                height={result.height}
                replayKey={replayKey}
                onSettled={onSettled}
                onError={(error) => setNotice(error.message)}
              />
            </div>
            <div className="actions">
              <button type="button" className="btn" onClick={() => setReplayKey((k) => k + 1)}>
                Replay
              </button>
              {/* Always here, waiting rather than arriving. The file is only ready once the last
                  piece lands, so rendering it conditionally made the row grow from two buttons
                  to three at exactly that moment — the buttons jumped sideways just as the
                  picture finished, which read as a flicker. */}
              <a
                className="btn"
                href={download ?? undefined}
                download="face-facet.png"
                aria-disabled={download ? undefined : "true"}
                tabIndex={download ? undefined : -1}
              >
                Download
              </a>
              {archive &&
                (saved ? (
                  <Link className="btn btn--dark" to={`/facet/${saved}`}>
                    Added — see it
                  </Link>
                ) : (
                  <button type="button" className="btn btn--dark" disabled={busy} onClick={share}>
                    Add to archive
                  </button>
                ))}
              <button type="button" className="btn" onClick={goHome}>
                Back
              </button>
            </div>

            {archive && !reporting && (
              <button type="button" className="linkish" onClick={() => setReporting(true)}>
                Looks off?
              </button>
            )}
            {archive && reporting && (
              <div className="report">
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
                  <button type="button" className="btn btn--dark" disabled={busy} onClick={report}>
                    Send
                  </button>
                  <button type="button" className="btn" onClick={() => setReporting(false)}>
                    Never mind
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {notice && (
          <p className="notice" role="alert">
            {notice}
          </p>
        )}
      </main>
    </div>
  );
}
