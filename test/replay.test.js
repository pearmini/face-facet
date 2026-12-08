// The library, tested against what a browser actually drew.
//
// Each fixture in test/fixtures holds the outlines one machine traced from a photograph, and
// everything the pipeline then made of them. Nothing below the tracing step touches a model or
// an image, so replaying those outlines here must reproduce that picture exactly — which is
// what makes a bug seen in somebody else's browser something this suite can hold on to.
//
// What is asserted is the handful of rules the drawing must never break, each of which has been
// broken at least once. What is merely reported is everything a deliberate change to the
// drawing is expected to move: piece counts, how fat the pieces are, how evenly sized. A
// tuning pass is supposed to change those, so failing on them would only teach us to ignore
// the suite.

import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {dirname, join} from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";
import polygonClipping from "polygon-clipping";
import {randomLcg} from "d3-random";
import {carve, trimNeedles} from "../src/carve.js";
import {openEdges} from "../src/triangulate.js";
import {compactness, polygonArea} from "../src/polygon.js";
import {DEFAULTS, GEOMETRY, facePieces} from "../src/shapes.js";
import {VERSION} from "./fixture.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

// Areas are compared as a share of the shape rather than in square pixels, because a hat and an
// iris are four orders of magnitude apart and one tolerance cannot serve both.
const SLACK = 1e-6;

function fixtures() {
  let names;
  try {
    names = readdirSync(FIXTURES);
  } catch {
    return [];
  }
  return names
    .filter((file) => file.endsWith(".outline.json"))
    .map((file) => file.slice(0, -".outline.json".length))
    .sort()
    .map((name) => {
      // Read defensively: a fixture half-written, hand-edited or saved without its expected
      // half used to throw while the cases were being gathered, and node then reported no
      // tests at all rather than one failing case.
      try {
        return {
          name,
          outline: JSON.parse(readFileSync(join(FIXTURES, `${name}.outline.json`), "utf8")),
          expected: JSON.parse(readFileSync(join(FIXTURES, `${name}.expected.json`), "utf8")),
        };
      } catch (error) {
        return {name, unreadable: error.message};
      }
    });
}

// Which face a region belongs to: "" for the first, "#2" and on for the rest.
const suffix = (name) => (name.match(/#\d+$/) ?? [""])[0];

const area = (rings) =>
  rings.reduce((sum, ring) => sum + polygonArea(ring[0]) - ring.slice(1).reduce((h, r) => h + polygonArea(r), 0), 0);

// A degenerate ring throws rather than returning nothing, and a ring that cannot be intersected
// has proved nothing either way — so the caller says which answer counts as a failure. Asking
// "do these overlap?" that is a large number; asking "is this one inside that one?" it is nought.
// Sharing one sentinel between the two quietly turned the containment check into a formality.
function intersection(a, b, onFailure) {
  try {
    return area(polygonClipping.intersection([a], [b]));
  } catch {
    return onFailure;
  }
}

const drawn = (list) => list.filter((shape) => !shape.feature && shape.type === "polygon");
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] : 0;
};

const cases = fixtures();

test("fixtures exist", () => {
  assert.ok(
    cases.length > 0,
    `no fixtures in test/fixtures. Run \`npm run dev\`, open a case and press Save to write one.`,
  );
});

// `facePieces` takes one option. Everything that used to be one is a constant now, and a key
// it no longer reads is ignored rather than refused — a stored portrait replays through an
// `options` column nothing can stop from holding an old key. Asserted rather than claimed,
// because an ignoring that nobody checks is indistinguishable from a reading that is broken.
test("options the library dropped change nothing", () => {
  // Named, not whichever fixture happens to sort first, and several seeds rather than one.
  // Both because a seed changing nothing is not the same as a seed being broken:
  // `reportWeldedHair` draws at 7 exactly what it draws at 42 — the two streams make the same
  // choices on it, while every other seed tried moves it — so had it sorted first, a single
  // `seed: 7` check would have failed over a coincidence.
  const {outline} = cases.find(({name}) => name === "portraitGlasses") ?? {};
  assert.ok(outline, "portraitGlasses is missing — point this at another fixture");
  const plain = JSON.stringify(facePieces(outline, {}));
  const stale = JSON.stringify(facePieces(outline, {trapezoids: 0, seam: 1, limit: 4, floor: 7}));
  assert.equal(stale, plain, "a dropped option still reaches the geometry");

  // And the one that is still live is still live — in both directions, since a seed that only
  // appeared to work would look exactly like this test passing.
  const moved = [1, 7, 7777].filter((seed) => JSON.stringify(facePieces(outline, {seed})) !== plain);
  assert.ok(moved.length, "no seed changes the picture, so seed no longer does anything");
  // `{seed: undefined}` must land on the default rather than on `randomLcg(undefined)`, which
  // seeds itself from `Math.random()`. This is the whole reason the destructure is not a spread.
  assert.equal(JSON.stringify(facePieces(outline, {seed: undefined})), plain, "an undefined seed is not the default");
});

for (const {name, outline, expected, unreadable} of cases) {
  test(name, async (t) => {
    assert.ok(!unreadable, `${name} could not be read: ${unreadable}`);
    assert.equal(outline.version, VERSION, `${name} was written by another version of the format`);
    assert.equal(expected.version, VERSION, `${name} was written by another version of the format`);
    // Read from the library rather than copied, or the day a default moves the test goes on
    // measuring against the old one and says everything is well.
    // The one thing a fixture may still carry. Anything else in there would be a key this
    // version of the library has stopped reading, which is drift rather than a setting.
    const options = outline.options ?? {};
    assert.deepEqual(
      Object.keys(options).filter((key) => key !== "seed"),
      [],
      `${name} carries options the library no longer reads`,
    );
    const slice = GEOMETRY.slice * Math.min(outline.width, outline.height);
    const tolerance = GEOMETRY.tolerance;
    // Flattened once, because the fixture is deliberately flat: `toFixture` already refuses to
    // mirror the API — it splits one result into two files, filters every shape through `FIELDS`,
    // parks `landmarks` in the outline half and stores no `contours` at all. A `stages` object
    // holding three of the four stages would look like `facePieces`'s and not be it.
    const played = facePieces(outline, options);
    const replayed = {...played.stages, pieces: played.pieces, notes: played.notes};

    // 1. The replay reproduces what the browser drew.
    //
    // This one comes first because every check below is only worth as much as this one: if the
    // same outlines stop giving the same picture, no measurement taken here says anything about
    // what anybody else sees.
    //
    // Compared structurally, and then to a tolerance rather than bit for bit. `Math.hypot`,
    // `atan2`, `cos` and `sin` are all implementation-defined in ECMAScript, and the library
    // leans on all four — so the browser's engine and this one disagree in the last bit or two,
    // which is a drift of about 1e-13 on a coordinate of 400. A tolerance of a millionth of a
    // pixel is six orders of magnitude tighter than anything visible and seven looser than the
    // noise. A real change to the drawing moves corners by pixels and trips this at once; a
    // change that flips a decision somewhere shows up as a different shape or piece count,
    // which is caught before any number is compared.
    await t.test("reproduces what the browser drew", () => {
      let worst = {drift: 0, at: ""};
      const walk = (is, was, at) => {
        if (Array.isArray(was)) {
          assert.ok(Array.isArray(is), `${at}: expected a list, got ${typeof is}`);
          assert.equal(is.length, was.length, `${at}: ${is.length} entries where the browser had ${was.length}`);
          was.forEach((item, i) => walk(is[i], item, `${at}[${i}]`));
        } else if (was && typeof was === "object") {
          assert.deepEqual(Object.keys(is).sort(), Object.keys(was).sort(), `${at}: different fields`);
          for (const key of Object.keys(was)) walk(is[key], was[key], `${at}.${key}`);
        } else if (typeof was === "number") {
          const drift = Math.abs(is - was);
          if (drift > worst.drift) worst = {drift, at, is, was};
          assert.ok(drift <= 1e-6, `${at}: ${is} where the browser had ${was}`);
        } else {
          assert.equal(is, was, `${at}`);
        }
      };
      for (const key of ["lobes", "placements", "shapes", "pieces"]) {
        walk(JSON.parse(JSON.stringify(replayed[key])), expected[key], key);
      }
      assert.deepEqual(replayed.notes, expected.notes, "the separation pass gave up somewhere else");
      t.diagnostic(
        worst.drift
          ? `widest drift from the browser ${worst.drift.toExponential(1)}px at ${worst.at}`
          : `identical to the browser, bit for bit`,
      );
    });

    // 2. The pieces of a shape are that shape, cut up: all of it, and none of it twice.
    //
    // `carve` cut a concave quad along the diagonal outside it, so its pieces covered 12626
    // square pixels of a 5560 pixel shape and one piece lay wholly inside its neighbour. Tried
    // at several seeds, because which pieces come off is a seeded choice and the rule has to
    // hold for all of them, not for the one the picture happens to use.
    await t.test("carves every outline into a partition of it", () => {
      for (const shape of drawn(replayed.shapes)) {
        const whole = polygonArea(shape.points);
        for (const seed of [1, 42, 7777]) {
          const pieces = carve(shape.points, {
            random: randomLcg(seed),
            trapezoids: GEOMETRY.trapezoids,
            least: GEOMETRY.bulk * outline.width * outline.height,
            smallest: GEOMETRY.sliver * outline.width * outline.height,
            gap: slice,
          });
          assert.ok(pieces?.length, `${name} ${shape.region} #${shape.id} carved into nothing at seed ${seed}`);
          const total = pieces.reduce((sum, piece) => sum + polygonArea(piece.points), 0);
          assert.ok(
            Math.abs(total - whole) <= whole * SLACK,
            `${name} ${shape.region} #${shape.id} seed ${seed}: pieces cover ${total.toFixed(1)} of ${whole.toFixed(1)}`,
          );
          for (let i = 0; i < pieces.length; i++) {
            for (let j = i + 1; j < pieces.length; j++) {
              const shared = intersection(pieces[i].points, pieces[j].points, Infinity);
              assert.ok(
                shared <= whole * SLACK,
                `${name} ${shape.region} #${shape.id} seed ${seed}: two pieces overlap by ${shared.toFixed(1)}`,
              );
            }
          }
        }
      }
    });

    // 3. No shape crosses another.
    //
    // This is what the separation pass exists to guarantee, and it is the thing reported broken
    // most often: hair over the nose, hair over a veil, a hat over hair.
    await t.test("keeps the shapes off one another", () => {
      const shapes = drawn(replayed.shapes);
      const worst = [];
      for (let i = 0; i < shapes.length; i++) {
        for (let j = i + 1; j < shapes.length; j++) {
          const shared = intersection(shapes[i].points, shapes[j].points, Infinity);
          if (shared <= 0) continue;
          const allowed = Math.min(polygonArea(shapes[i].points), polygonArea(shapes[j].points)) * tolerance;
          if (shared > allowed) {
            worst.push(
              `${shapes[i].region} #${shapes[i].id} x ${shapes[j].region} #${shapes[j].id} = ${shared.toFixed(1)}px² ` +
                `(allowed ${allowed.toFixed(1)})`,
            );
          }
        }
      }
      assert.deepEqual(worst, [], `shapes overlap:\n  ${worst.join("\n  ")}`);
    });

    // 3b. A face wearing glasses wears two lenses, and a face wearing none wears none.
    //
    // Asserted rather than reported, because there is no number of lenses other than two that a
    // pair of glasses can have — this is a fact about the world, not a tuning choice. It has
    // been broken in both directions: hair cutting a lens in two bought a third circle, and a
    // turned head lost one altogether. Three of the fixtures below are the reports those came
    // from, replayed.
    //
    // Both directions are checked, because the ways this can break are opposite and a test that
    // skipped the empty case would be blind to the worst of them: a fringe lying across both
    // lenses once left a face in glasses wearing none at all, which an "only count faces that
    // drew something" check cannot see.
    //
    // Faces are counted from the irises, which carry `#2` from the second face onward.
    await t.test("gives a face in glasses two lenses, and no face one", () => {
      const faces = new Set(
        outline.regions.filter((region) => region.type === "circle").map((region) => suffix(region.name)),
      );
      const drew = new Map([...faces].map((face) => [face, 0]));
      for (const lens of replayed.pieces.filter((shape) => shape.thickness)) {
        drew.set(suffix(lens.region), (drew.get(suffix(lens.region)) ?? 0) + 1);
      }
      // Whether this face had glasses at all, read from the traced mask rather than from what
      // was drawn — the question is whether the drawing matches the photograph, so it cannot be
      // answered out of the drawing.
      const wears = new Set(
        outline.regions
          .filter((region) => region.type === "ellipse" && region.hollow && (region.rings ?? []).length)
          .map((region) => suffix(region.name)),
      );
      for (const [face, count] of drew) {
        const who = `${name}: face ${face || "1"}`;
        if (!wears.has(face)) {
          assert.equal(count, 0, `${who} wears no glasses but draws ${count} lenses`);
        } else {
          // Two, not "an even number": three lenses and one are both failures that have
          // happened, and nothing here should ever produce four on one face.
          assert.equal(count, 2, `${who} wears glasses but draws ${count} lenses`);
        }
      }
    });

    // 4. A piece stays inside the shape it came from.
    await t.test("keeps every piece within its own outline", () => {
      const byId = new Map(drawn(replayed.shapes).map((shape) => [shape.id, shape]));
      for (const piece of drawn(replayed.pieces)) {
        const shape = byId.get(piece.shape);
        assert.ok(shape, `${name}: piece of ${piece.region} points at shape #${piece.shape}, which is not there`);
        const own = polygonArea(piece.points);
        const inside = intersection(piece.points, shape.points, 0);
        assert.ok(
          own - inside <= own * 0.02,
          `${name} ${piece.region} #${piece.shape}: ${(100 * (1 - inside / own)).toFixed(1)}% of a piece lies outside its shape`,
        );
      }
    });

    // 5. Every cut has its gap opened.
    //
    // Twice I "fixed" a runaway mitered corner by sliding it along its ray, and twice the gaps
    // collapsed to between nothing and seven hundredths of a slice while every other measure
    // looked fine. Both times the pictures still passed every other check here.
    //
    // Measured where the gap is actually made: `openEdges` pulls each chord back by half a
    // slice, so the test re-runs the carving — same seed, same order, so the same stream of
    // choices — and watches each chord move. Two things make this the right place to look
    // rather than the distance between finished pieces. A piece's other edges are the shape's
    // own outline, and two pieces can pass as close as the shape is narrow with nothing wrong.
    // And where two chords meet at a corner, pieces that never shared a chord come nearer than
    // a slice to one another: on the fleece, 13.8px of a 28.4px slice, which is geometry, not a
    // fault.
    //
    // The floor is four tenths rather than a whole half because a corner that would have to
    // travel too far is left where it stands, and a chord with one corner held moves half as
    // far at its middle. Across the ten cases 117 chords move between 0.503 and 2.6 halves,
    // median 1.36, so nothing sits near the floor — while the bug this is here for would read
    // between 0 and 0.14.
    await t.test("opens the gap along every cut", () => {
      const shapes = drawn(replayed.shapes);
      for (const [i, piece] of drawn(replayed.pieces).entries()) {
        for (const other of drawn(replayed.pieces).slice(i + 1)) {
          if (other.shape !== piece.shape) continue;
          const shared = intersection(piece.points, other.points, Infinity);
          assert.ok(shared <= 1, `${name} shape #${piece.shape}: two drawn pieces overlap by ${shared.toFixed(1)}px²`);
        }
      }

      // The shapes are carved in the order they were placed, which is the order they are
      // returned in reversed — they are flipped at the end so the big ones are painted first.
      const random = randomLcg(options.seed ?? DEFAULTS.seed);
      const drawnPieces = drawn(replayed.pieces);
      let at = 0;
      let worst = Infinity;
      for (const shape of [...shapes].reverse()) {
        const pieces =
          carve(shape.points, {
            random,
            trapezoids: GEOMETRY.trapezoids,
            least: GEOMETRY.bulk * outline.width * outline.height,
            smallest: GEOMETRY.sliver * outline.width * outline.height,
            gap: slice,
          }) ?? [];
        for (const raw of pieces) {
          // The same two steps shapes.js takes between carving and drawing, in the same order:
          // the needles come off and then the gap opens. This block exists to prove the re-run
          // has not drifted from the pipeline, so it has to follow the pipeline exactly.
          const piece = trimNeedles(raw);
          const opened = openEdges(piece.points, piece.cuts, slice);
          // If this does not line up, the re-run has drifted from the pipeline and every
          // measurement below it is meaningless, so it is checked rather than assumed.
          const drew = drawnPieces[at++];
          assert.equal(drew.shape, shape.id, `${name}: re-carving fell out of step at piece ${at - 1}`);
          assert.deepEqual(
            opened.map((p) => p.map((v) => Math.round(v * 1e6))),
            drew.points.map((p) => p.map((v) => Math.round(v * 1e6))),
            `${name} shape #${shape.id}: re-carving gave a different piece`,
          );
          for (let k = 0; k < piece.points.length; k++) {
            if (!piece.cuts[k]) continue;
            const was = piece.points;
            const mid = (list, a, b) => [(list[a][0] + list[b][0]) / 2, (list[a][1] + list[b][1]) / 2];
            const before = mid(was, k, (k + 1) % was.length);
            const after = mid(opened, k, (k + 1) % opened.length);
            const moved = Math.hypot(after[0] - before[0], after[1] - before[1]) / (slice / 2);
            worst = Math.min(worst, moved);
            assert.ok(
              moved >= 0.4,
              `${name} shape #${shape.id}: a cut moved ${(moved * slice) / 2}px, ` +
                `${moved.toFixed(3)} of the half-slice it was asked for`,
            );
          }
        }
      }
      assert.equal(
        at,
        drawnPieces.length,
        `${name}: re-carving made ${at} pieces where the picture has ${drawnPieces.length}`,
      );
      t.diagnostic(
        `narrowest cut gap ${worst.toFixed(3)} of a half-slice (${((worst * slice) / 2).toFixed(1)}px of ${(slice / 2).toFixed(1)}px)`,
      );
    });

    // Everything a deliberate change is meant to move. Reported, never asserted.
    const pieces = drawn(replayed.pieces);
    const fats = pieces.map((piece) => compactness(piece.points));
    const areas = pieces.map((piece) => polygonArea(piece.points));
    const was = drawn(expected.pieces);
    t.diagnostic(
      `${pieces.length} pieces from ${drawn(replayed.shapes).length} shapes` +
        (was.length === pieces.length ? "" : ` (was ${was.length})`),
    );
    t.diagnostic(
      `fatness median ${median(fats).toFixed(3)}, worst ${Math.min(...fats).toFixed(3)}; ` +
        `size spread ${(Math.max(...areas) / Math.min(...areas)).toFixed(0)}x; ` +
        `${fats.filter((f) => f < 0.2).length} pieces under 0.2`,
    );
    if (replayed.notes.length) for (const note of replayed.notes) t.diagnostic(`note: ${note}`);
  });
}
