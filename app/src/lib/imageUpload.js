// Somewhere a phone can reach the picture from, for as long as a show lasts.
//
// Taken from infinite-landscape, which has run this at shows already: litterbox is catbox's
// temporary half, it needs no key and no account, and a file put there dies on its own. Same
// service and same expiry here rather than something new, so there is one thing to understand
// when it breaks at a show and one thing to replace if it goes away.
//
// What this means, said plainly because the dialog has to say it too: pressing Scan sends the
// rendered portrait — the drawing, never the photograph — to a third party, and for the next
// day anybody holding the link can open it. The link is unlisted, not private.
const LITTERBOX_UPLOAD = "https://litterbox.catbox.moe/resources/internals/api.php";
const EXPIRY = "24h";

/**
 * Put a PNG where a QR code can point at it.
 *
 * @param {Blob} blob the rendered portrait
 * @param {string} name file stem, without the extension
 * @returns {Promise<string>} a public URL to the image
 */
export async function uploadPng(blob, name) {
  const form = new FormData();
  form.append("reqtype", "fileupload");
  form.append("time", EXPIRY);
  form.append("fileToUpload", blob, `${name}.png`);

  // `fetch` rejects with "Failed to fetch" when the network is down or the host refuses the
  // request, which is true and useless to somebody standing in front of a kiosk. Said again in
  // words that suggest what to do.
  let response;
  try {
    response = await fetch(LITTERBOX_UPLOAD, {method: "POST", body: form});
  } catch {
    throw new Error("Could not reach the image host. Check the connection and try again.");
  }
  if (!response.ok) throw new Error(`The image host refused it (${response.status}). Try again.`);

  // The body is the URL itself, as text. On failure it is an error message with the same 200,
  // which is why this checks what came back rather than trusting the status.
  const url = (await response.text()).trim();
  if (!url.startsWith("http")) throw new Error("The image host sent something unexpected.");
  return url;
}

export const LINK_LIFETIME = "24 hours";
