// A name for this browser, so someone can delete a portrait they added.
//
// Lifted from bio-glyph, where it earned its place: no accounts, no email, no cookie banner —
// a random id in localStorage, sent as a header, matched by a row-level policy. Worth repeating
// that it proves nothing. The header is whatever the client says it is, and the column is
// readable by anyone, so a determined person can delete someone else's portrait. For an archive
// of drawings that is the right trade against making people sign in; it would not be for
// anything that mattered.
const KEY = "facefacet_browser_id";

let sessionId = null;

export function getBrowserId() {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    // Private mode, or storage turned off. A per-session id, minted once for this tab: the
    // constant that used to be here was shared by every such client, so they shared one
    // rate-limit bucket and anyone could delete their portraits just by sending it. Random
    // still satisfies the `char_length >= 8` check; "delete mine" simply lasts the session,
    // which is the trade this comment always described.
    sessionId ??= crypto.randomUUID();
    return sessionId;
  }
}
