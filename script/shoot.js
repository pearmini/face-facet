// Renders a dev case in a real browser and saves the picture.
//
//   node script/shoot.js [case] [--out dir]
//
// Leaves <case>.png in the output directory, by default shots/, which is not checked in.
//
// It used to write the geometry out as JSON beside the picture, which was the only way to
// measure a real portrait from here. The fixtures do that properly now — saved from the page,
// checked in, and replayable without a browser — so all that is left for this to do is the one
// thing they cannot: drawing is `d3-selection` against a real DOM, so a browser is still the
// only way to turn the geometry into something to look at.
import {mkdirSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium} from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parse(argv) {
  const args = {name: "portraitMan", out: join(root, "shots")};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out") args.out = resolve(argv[++i]);
    else rest.push(argv[i]);
  }
  if (rest.length) args.name = rest[0];
  return args;
}

const {name, out} = parse(process.argv.slice(2));

// No `root` of its own: the config at the top of the repository sets it to test/, and passing
// one here would send Vite looking for a config inside test/, where there is none.
const server = await createServer({logLevel: "warn"});
await server.listen();
const {port} = server.config.server;
const browser = await chromium.launch();
const context = await browser.newContext({viewport: {width: 2000, height: 1400}});
const page = await context.newPage();
page.on("console", (message) => {
  if (message.type() === "error") console.error("page error:", message.text());
});

try {
  await page.goto(`http://localhost:${port}/?name=${name}`, {waitUntil: "load"});
  // The models are fetched on the first run, so the wait is generous.
  await page.waitForFunction(() => !document.body.textContent.includes("Loading…"), null, {timeout: 600000});
  await page.waitForTimeout(500);

  mkdirSync(out, {recursive: true});
  const png = join(out, `${name}.png`);
  // The second div holds the panels; the first is the menu and the Save button above them.
  await page.locator("div").nth(1).screenshot({path: png});
  console.log(png);
} finally {
  await browser.close();
  await server.close();
}
