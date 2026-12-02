import {useEffect} from "react";

// Keeps the screen awake while the camera is up or a face is being worked out.
//
// Several seconds of staring at a still preview is exactly how long a phone waits before
// dimming, and a screen that sleeps mid-generation looks like a crash.
//
// Re-requested when the tab comes back, because the browser releases the lock whenever the page
// is hidden and does not hand it back on its own. Wrapped in try/catch throughout: Firefox and
// older Safari have no wakeLock at all, and this is a comfort, not a feature.
export function useWakeLock(active) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return undefined;
    let sentinel = null;
    let dropped = false;

    const acquire = async () => {
      try {
        const lock = await navigator.wakeLock.request("screen");
        // The request can outlive the effect. Cleanup already ran while `sentinel` was null, so
        // storing this now would hold the screen awake with nobody left to release it — and
        // `active` is false by then, so the effect never runs again to notice.
        if (dropped) {
          await lock.release();
          return;
        }
        sentinel = lock;
      } catch {
        // Denied, or the page is not visible. Nothing to do and nothing worth saying.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && !dropped) void acquire();
    };

    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      dropped = true;
      document.removeEventListener("visibilitychange", onVisible);
      try {
        void sentinel?.release();
      } catch {
        // Already gone.
      }
    };
  }, [active]);
}
