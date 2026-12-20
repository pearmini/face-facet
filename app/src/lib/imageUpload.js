import {getSupabase} from "./supabase.js";

// Somewhere a phone can reach the picture from, for as long as a show lasts.
//
// Three hosts, tried in order, first one that answers with a URL wins. Not belt and braces for
// its own sake: on 19 December 2026 litterbox answered 500 to every PNG over about 64 KB — a
// portrait is around 218 KB — while its own site was up, and after a handful of retries from
// one address it started answering 403 instead. Both of those matter at a show. The thing fails
// for everybody at once, and a visitor pressing Scan again because nothing happened is how the
// kiosk gets itself blocked.
//
// The order is deliberate, and it is least-cost-first rather than most-reliable-first:
//
//   1. litterbox  — catbox's temporary half, taken from infinite-landscape, which has run it at
//                   shows already. No key, no account, and the file dies in 24 hours, which is
//                   the shortest life of the three and so the best one to ask for first.
//   2. catbox     — same operator, permanent half. Healthy when litterbox is not. Nothing it
//                   holds ever expires, which is the cost of the picture arriving rather than
//                   not.
//   3. Supabase   — our own bucket, and the only one of the three that is. Reached for last
//                   because it spends our storage and our free tier, not because it is worse;
//                   it is the one that cannot be taken away by somebody else's outage.
//
// Of the other free hosts, almost none can be used from a browser at all. 0x0.st has uploads
// disabled, x0.at is down, uguu.se and bashupload.com no longer resolve, tmpfiles.org serves an
// advertising page instead of the image, and the pomf family — pomf.lain.la, qu.ax — upload
// fine but send no `access-control-allow-origin`, so the page cannot read the address back out.
//
// What this means, said plainly because the READMEs have to say it too: pressing Scan sends the
// rendered portrait — the drawing, never the photograph — somewhere else, and anybody holding
// the link can open it. The link is unlisted, not private. On litterbox it dies in a day; on
// the other two it stays until it is deleted.
const BUCKET = "portraits";

// A host that hangs must not hold the next one up. Somebody is standing in front of this with a
// queue behind them, so a host gets twenty seconds to answer and then it is the next one's turn.
const PATIENCE = 20000;

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("took too long")), ms));
}

/** catbox and its temporary half: one form post, and the body comes back as the URL itself. */
function catboxHost(label, url, fields) {
  return {
    label,
    async send(blob, name) {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      form.append("fileToUpload", blob, `${name}.png`);

      let response;
      try {
        response = await fetch(url, {method: "POST", body: form});
      } catch {
        // `fetch` rejects with "Failed to fetch" when the network is down or the host refuses
        // the request, which is true and useless to somebody standing in front of a kiosk.
        throw new Error("could not be reached");
      }
      if (!response.ok) throw new Error(`refused it (${response.status})`);

      // The body is the URL itself, as text. On failure it is an error message with the same
      // 200, which is why this checks what came back rather than trusting the status.
      const text = (await response.text()).trim();
      if (!text.startsWith("http")) throw new Error("sent something unexpected");
      return text;
    },
  };
}

const HOSTS = [
  catboxHost("litterbox", "https://litterbox.catbox.moe/resources/internals/api.php", {
    reqtype: "fileupload",
    // Their temporary half takes an expiry; the permanent one rejects the field.
    time: "24h",
  }),
  catboxHost("catbox", "https://catbox.moe/user/api.php", {reqtype: "fileupload"}),
  {
    label: "supabase",
    async send(blob, name) {
      const supabase = getSupabase();
      // The same two variables the gallery needs. Without them there is no bucket to reach and
      // this is simply not one of the hosts.
      if (!supabase) throw new Error("is not configured");

      // A name nobody else can land on. Two people at a show press Scan within a second of each
      // other and both files are called face-facet.png; `upsert` is left off, so the second one
      // would be refused rather than quietly overwrite the first.
      const path = `${name}-${crypto.randomUUID()}.png`;
      const {error} = await supabase.storage.from(BUCKET).upload(path, blob, {contentType: "image/png"});
      if (error) throw new Error(error.message);

      // Public bucket, so this is string assembly rather than a request.
      return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    },
  },
];

/**
 * Put a PNG where a QR code can point at it.
 *
 * @param {Blob} blob the rendered portrait
 * @param {string} name file stem, without the extension
 * @returns {Promise<string>} a public URL to the image
 */
export async function uploadPng(blob, name) {
  const failures = [];
  for (const host of HOSTS) {
    try {
      return await Promise.race([host.send(blob, name), timeout(PATIENCE)]);
    } catch (error) {
      // Carried to the end and named in the message. A visitor cannot act on "litterbox refused
      // it (500)" and will not read it, but whoever brought the laptop can, and the alternative
      // is a dialog that says a thing went wrong and nothing about which thing.
      failures.push(`${host.label} ${error.message}`);
      console.warn(`Image upload failed: ${host.label} ${error.message}`);
    }
  }
  // Every host is down, which is a different thing from one being down, and the only honest
  // advice left is to try again.
  throw new Error(
    `Could not save the picture just now — no image host would take it. Try again. (${failures.join("; ")})`,
  );
}
