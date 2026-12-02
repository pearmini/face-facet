import {mkdirSync, writeFileSync} from "node:fs";
import {join, resolve} from "node:path";
import {defineConfig} from "vite";

const FIXTURES = resolve(import.meta.dirname, "test/fixtures");

// Lets the Save button on the dev page write a fixture into the repository.
//
// The page is the only thing that can produce one. Both models run in the browser, and their
// answers depend on the machine — so the outlines a fixture records are the outlines of
// whoever clicked the button, which is exactly the point. Nothing on the Node side ever writes
// one from a photograph: `script/shoot.js` only takes screenshots. `script/bless.js` does
// rewrite the expected half of a fixture, but it recomputes it from outlines already saved
// here rather than tracing a picture of its own.
function saveFixture() {
  return {
    name: "save-fixture",
    configureServer(server) {
      server.middlewares.use("/fixture", (request, response, next) => {
        if (request.method !== "POST") return next();
        // Only from the dev page itself. A dev server answers on localhost to whatever is
        // running in the browser, so without this any other page open at the time could
        // overwrite a fixture.
        const from = request.headers.origin;
        if (from && from !== `http://${request.headers.host}` && from !== `https://${request.headers.host}`) {
          response.statusCode = 403;
          return response.end(JSON.stringify({ok: false, error: `not from this page: ${from}`}));
        }
        // Decoded as one stream rather than chunk by chunk. A body runs to a couple of hundred
        // kilobytes and arrives in pieces, and a character split across two of them comes back
        // as U+FFFD if each piece is turned into text on its own — the notes are full of em
        // dashes, so a fixture would be saved quietly corrupted.
        request.setEncoding("utf8");
        let body = "";
        request.on("data", (chunk) => (body += chunk));
        request.on("end", () => {
          response.setHeader("content-type", "application/json");
          try {
            const {name, files} = JSON.parse(body);
            // The name arrives from a page and is about to name a file, so it is checked rather
            // than trusted: a case is a JavaScript export name and cannot hold a slash or a dot.
            if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) throw new Error(`not a case name: ${JSON.stringify(name)}`);
            mkdirSync(FIXTURES, {recursive: true});
            const written = [];
            for (const [suffix, text] of Object.entries(files)) {
              if (!/^[a-z]+\.json$/.test(suffix)) throw new Error(`not a fixture file: ${JSON.stringify(suffix)}`);
              if (typeof text !== "string") throw new Error(`${suffix} is not text`);
              const path = join(FIXTURES, `${name}.${suffix}`);
              writeFileSync(path, text);
              written.push({file: `test/fixtures/${name}.${suffix}`, bytes: text.length});
            }
            console.log(`saved ${written.map((d) => `${d.file} (${(d.bytes / 1024).toFixed(1)} KB)`).join(", ")}`);
            response.end(JSON.stringify({ok: true, written}));
          } catch (error) {
            response.statusCode = 400;
            response.end(JSON.stringify({ok: false, error: error.message}));
          }
        });
      });
    },
  };
}

export default defineConfig({
  root: "test",
  // Where to find .env files. It would otherwise be `root`, which is test/ — so the dev page
  // would need its own copy of the Supabase variables, and a second copy of a key is a second
  // thing to rotate. Pointed at app/ instead, the page and the app read the one file.
  //
  // Only VITE_-prefixed names reach the browser, which is the two the app already publishes in
  // its own bundle: the project URL and the anon key.
  envDir: resolve(import.meta.dirname, "app"),
  plugins: [saveFixture()],
});
