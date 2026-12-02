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
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(() => callback.current(), after);
    };
    const events = ["pointerdown", "keydown", "touchstart", "wheel"];
    for (const event of events) window.addEventListener(event, restart, {passive: true});
    // Coming back to the tab counts as attention; being away does not count as idling, or a
    // phone in a pocket would reset the moment it woke.
    const onVisible = () => document.visibilityState === "visible" && restart();
    document.addEventListener("visibilitychange", onVisible);
    restart();
    return () => {
      clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, restart);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, after]);
}
