// Renders a dev case in a real browser and saves what it drew.
//
// The pipeline only runs where the models run, so until now every question about a real
// portrait had to be answered from a screenshot pasted into the conversation. This puts the
// page under a browser here: a picture to look at, and the geometry behind it to measure.
//
//   node script/shoot.js [case] [--out dir] [--options '{"seam":0}']
//
// Leaves <case>.png and <case>.json in the output directory. The models are fetched on the
// first run and cached by the browser profile after that.
import {mkdirSync, writeFileSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium} from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parse(argv) {
  const args = {name: "portraitMan", out: join(root, "shots"), options: null};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out") args.out = resolve(argv[++i]);
    else if (argv[i] === "--options") args.options = argv[++i];
    else rest.push(argv[i]);
  }
  if (rest.length) args.name = rest[0];
  return args;
}

const {name, out, options} = parse(process.argv.slice(2));

const server = await createServer({root: join(root, "test"), logLevel: "warn"});
await server.listen();
const {port} = server.config.server;
const browser = await chromium.launch();
// A profile that outlives the run, so the models are downloaded once rather than every time.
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

  const shapes = await page.evaluate(
    async ([name, options, entry]) => {
      const cases = await import("./cases/index.js");
      // Outside the dev server's root, so it is reached by absolute path rather than relative.
      const {facet} = await import(/* @vite-ignore */ entry);
      const {loadImage} = await import("./render.js");
      // Mirrors what the case itself loads, so the numbers describe the picture beside them.
      const file = cases[name].file;
      const image = await loadImage(`./images/${file}`);
      const result = await facet(image, options ? JSON.parse(options) : cases[name].options);
      const {width, height} = result;
      const keep = (list) =>
        list.map(({type, region, feature, id, shape, cuts, points, cx, cy, rx, ry, radius, rotate, thickness}) =>
          Object.fromEntries(
            Object.entries({
              type,
              region,
              feature,
              id,
              shape,
              cuts,
              points,
              cx,
              cy,
              rx,
              ry,
              radius,
              rotate,
              thickness,
            }).filter(([, v]) => v !== undefined),
          ),
        );
      return {
        width,
        height,
        lobes: keep(result.lobes),
        placements: keep(result.placements),
        shapes: keep(result.shapes),
        triangles: keep(result.triangles),
      };
    },
    [name, options, "/@fs" + join(root, "src/index.js")],
  );

  mkdirSync(out, {recursive: true});
  const png = join(out, `${name}.png`);
  const json = join(out, `${name}.json`);
  await page.locator("div").nth(1).screenshot({path: png});
  writeFileSync(json, JSON.stringify(shapes, null, 2));
  console.log(png);
  console.log(json);
} finally {
  await browser.close();
  await server.close();
}
