import {useEffect, useRef} from "react";

// Sends the app home after a while with nobody touching it.
//
// bio-glyph had nothing like this, and at a show it told: once somebody walked away their face
// stayed on the screen until the next person thought to press Back. The first thing a stranger
// should see is the invitation, not the last visitor's portrait.
//
// Disabled while the pipeline is running. A face takes several seconds to work out, and firing
// a reset in the middle of it throws away work the person is still waiting for — the epoch
// guard would discard the result anyway, so they would be left with nothing and no explanation.
export function useIdleReset(onReset, {enabled = true, after = 90_000} = {}) {
  const callback = useRef(onReset);
  callback.current = onReset;

  useEffect(() => {
    if (!enabled) return undefined;
    let timer = 0;
    let deferred = false;
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(fire, after);
    };
    // Any real sign of a person starts the clock over AND forgives the deferral below, so the
    // grace is per visit rather than something a single press buys forever.
    const touched = () => {
      deferred = false;
      restart();
    };
    // Not out from under a dialog on the first try. Somebody holding a phone up to the QR code
    // in show mode is perfectly still and touching nothing, which is exactly what this hook
    // reads as having walked away — and the reset would take the portrait they are trying to
    // save with it. The same is true of anybody reading the "Looks off?" form before typing.
    //
    // Once, though, and once only. Deferring every time means an open dialog pins the kiosk
    // forever: the visitor scans, pockets their phone and leaves, and the next stranger finds
    // the last one's portrait on screen beside a live link to their image. That is the exact
    // failure this hook exists to prevent, so the second window reclaims the screen.
    const fire = () => {
      if (!deferred && document.querySelector("dialog[open]")) {
        deferred = true;
        return restart();
      }
      deferred = false;
      callback.current();
    };
    const events = ["pointerdown", "keydown", "touchstart", "wheel"];
    for (const event of events) window.addEventListener(event, touched, {passive: true});
    // Coming back to the tab counts as attention; being away does not count as idling, or a
    // phone in a pocket would reset the moment it woke.
    const onVisible = () => document.visibilityState === "visible" && touched();
    document.addEventListener("visibilitychange", onVisible);
    restart();
    return () => {
      clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, touched);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, after]);
}
